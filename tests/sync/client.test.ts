import { describe, it, expect } from 'vitest';
import { ScriptSyncClient, type SyncTransport } from '@/lib/sync/client';
import { applyOps, ordered, type ScriptState } from '@/lib/sync/engine';
import type { LoggedOp } from '@/lib/sync/ops';

/** The server route, in memory. */
function memoryServer() {
  const state: ScriptState = { head: 0, elements: new Map(), tombstones: new Map(), seen: new Set() };
  const log: LoggedOp[] = [];
  let ids = 0;
  const transport = (online: () => boolean): SyncTransport => ({
    async push({ client_id, ops, since }) {
      if (!online()) throw new Error('offline');
      const out = applyOps(state, ops, { client_id, user_id: 'u', newId: () => `srv-${++ids}` });
      log.push(...out.logged);
      return { head: state.head, results: out.results, ops: log.filter((r) => r.seq > since), more: false };
    },
    async pull(since) {
      if (!online()) throw new Error('offline');
      if (since === 0) return { head: state.head, ops: [], snapshot: [...state.elements.values()], more: false };
      return { head: state.head, ops: log.filter((r) => r.seq > since), more: false };
    },
  });
  return { state, transport };
}

let n = 0;
const ids = () => `id-${++n}`;

describe('ScriptSyncClient', () => {
  it('two devices edit offline and converge', async () => {
    const srv = memoryServer();
    let aOnline = true, bOnline = true;
    const a = new ScriptSyncClient('ipad', srv.transport(() => aOnline), ids);
    const b = new ScriptSyncClient('iphone', srv.transport(() => bOnline), ids);
    const h = a.insert(null, { element_type: 'scene_heading', content: 'INT. CAFE - DAY' });
    const x = a.insert(h, { element_type: 'action', content: 'Mai walks into the cafe.' });
    await a.sync();
    await b.sync();
    expect(b.elements().map((e) => e.content)).toEqual(['INT. CAFE - DAY', 'Mai walks into the cafe.']);

    aOnline = bOnline = false;
    a.edit(x, 'Mai storms into the cafe.');
    b.edit(x, 'Mai walks into the empty cafe.');
    b.insert(h, { element_type: 'action', content: 'Rain on the windows.' });
    await expect(a.sync()).rejects.toThrow('offline');
    expect(a.queue.length).toBe(1); // nothing lost while offline

    aOnline = bOnline = true;
    await b.sync();
    await a.sync();
    await b.sync();
    const want = ['INT. CAFE - DAY', 'Rain on the windows.', 'Mai storms into the empty cafe.'];
    expect(a.elements().map((e) => e.content)).toEqual(want);
    expect(b.elements().map((e) => e.content)).toEqual(want);
    expect(ordered(srv.state.elements.values()).map((e) => e.content)).toEqual(want);
  });

  it('keeps both lines when the same words were changed', async () => {
    const srv = memoryServer();
    const a = new ScriptSyncClient('a', srv.transport(() => true), ids);
    const b = new ScriptSyncClient('b', srv.transport(() => true), ids);
    const x = a.insert(null, { element_type: 'dialogue', content: 'I never liked masks.' });
    await a.sync(); await b.sync();
    a.edit(x, 'I always liked masks.');
    b.edit(x, 'I secretly liked masks.');
    await a.sync(); await b.sync(); await a.sync();
    expect(a.elements().map((e) => e.content)).toEqual(['I always liked masks.', 'I secretly liked masks.']);
    expect(b.conflicts[0]?.status).toBe('conflict');
  });

  it('a retried push after a lost answer applies once', async () => {
    const srv = memoryServer();
    const t = srv.transport(() => true);
    let drop = true;
    const flaky: SyncTransport = { ...t, push: async (body) => { const r = await t.push(body); if (drop) { drop = false; throw new Error('lost'); } return r; } };
    const a = new ScriptSyncClient('a', flaky, ids);
    a.insert(null, { element_type: 'action', content: 'Once.' });
    await expect(a.sync()).rejects.toThrow('lost');
    await a.sync();
    expect(srv.state.elements.size).toBe(1);
    expect(a.elements().map((e) => e.content)).toEqual(['Once.']);
  });

  it('folds edits into a pending insert and drops a pending insert on delete', async () => {
    const srv = memoryServer();
    const a = new ScriptSyncClient('a', srv.transport(() => true), ids);
    const x = a.insert(null, { element_type: 'action', content: 'M' });
    a.edit(x, 'Ma');
    a.edit(x, 'Mai');
    expect(a.queue.length).toBe(1);
    const y = a.insert(x, { element_type: 'action', content: 'gone' });
    a.delete(y);
    expect(a.queue.length).toBe(1);
    await a.sync();
    expect(a.elements().map((e) => e.content)).toEqual(['Mai']);
  });

  it('survives a reload from its saved snapshot', async () => {
    const srv = memoryServer();
    const a = new ScriptSyncClient('a', srv.transport(() => false), ids);
    await a.sync().catch(() => {});
    a.insert(null, { element_type: 'action', content: 'Typed on the train.' });
    const saved = JSON.parse(JSON.stringify(a.save()));
    const again = new ScriptSyncClient('a', srv.transport(() => true), ids);
    again.load(saved);
    await again.sync();
    expect([...srv.state.elements.values()].map((e) => e.content)).toEqual(['Typed on the train.']);
  });

  it('an edit made while a push is on its way is not lost', async () => {
    const srv = memoryServer();
    const t = srv.transport(() => true);
    let during: (() => void) | null = null;
    const slow: SyncTransport = { ...t, push: async (body) => { const r = await t.push(body); during?.(); during = null; return r; } };
    const a = new ScriptSyncClient('a', slow, ids);
    const x = a.insert(null, { element_type: 'action', content: 'Mai' });
    during = () => a.edit(x, 'Mai runs');
    await a.sync();
    expect(a.queue.length).toBe(1);
    during = () => a.edit(x, 'Mai runs home.');
    await a.sync();
    await a.sync();
    expect(a.queue.length).toBe(0);
    expect(a.elements().map((e) => e.content)).toEqual(['Mai runs home.']);
    expect(ordered(srv.state.elements.values()).map((e) => e.content)).toEqual(['Mai runs home.']);
    expect(a.conflicts).toEqual([]);
  });

  it('a delete made while the insert is on its way waits for its revision', async () => {
    const srv = memoryServer();
    const t = srv.transport(() => true);
    let during: (() => void) | null = null;
    const slow: SyncTransport = { ...t, push: async (body) => { const r = await t.push(body); during?.(); during = null; return r; } };
    const a = new ScriptSyncClient('a', slow, ids);
    const x = a.insert(null, { element_type: 'action', content: 'Gone soon.' });
    during = () => a.delete(x);
    await a.sync();
    expect(a.queue[0]).toMatchObject({ kind: 'delete', base_rev: -1 });
    await a.sync();
    expect(a.queue.length).toBe(0);
    expect(srv.state.elements.size).toBe(0);
    expect(a.elements()).toEqual([]);
    expect(a.conflicts).toEqual([]);
  });

  it('inserts after two lines that got the same key on two offline devices', async () => {
    const srv = memoryServer();
    const a = new ScriptSyncClient('mac', srv.transport(() => true), ids);
    const b = new ScriptSyncClient('linux', srv.transport(() => true), ids);
    a.insert(null, { element_type: 'action', content: 'From the Mac.' });
    b.insert(null, { element_type: 'action', content: 'From Linux.' });
    await a.sync();
    await b.sync();
    await a.sync();
    const els = a.elements();
    expect(els[0].sort_key).toBe(els[1].sort_key);
    expect(() => a.insert(els[0].id, { element_type: 'action', content: 'Between ties.' })).not.toThrow();
    await a.sync();
    expect(ordered(srv.state.elements.values()).map((e) => e.content)).toContain('Between ties.');
  });
});

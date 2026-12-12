import { describe, it, expect } from 'vitest';
import { ScriptSyncClient, type SyncTransport } from '@/lib/sync/client';
import { applyOps, ordered, type ScriptState } from '@/lib/sync/engine';
import { diffIntoClient, rowsFromClient, usesOpLog } from '@/lib/sync/bridge';
import type { LoggedOp } from '@/lib/sync/ops';
import type { ScriptElement } from '@/lib/types';

function server() {
  const state: ScriptState = { head: 0, elements: new Map(), tombstones: new Map(), seen: new Set() };
  const log: LoggedOp[] = [];
  const t: SyncTransport = {
    async push({ client_id, ops, since }) {
      const out = applyOps(state, ops, { client_id, user_id: 'u', newId: () => crypto.randomUUID() });
      log.push(...out.logged);
      return { head: state.head, results: out.results, ops: log.filter((r) => r.seq > since), more: false };
    },
    async pull(since) {
      return since === 0
        ? { head: state.head, ops: [], snapshot: Array.from(state.elements.values()), more: false }
        : { head: state.head, ops: log.filter((r) => r.seq > since), more: false };
    },
  };
  return { state, t };
}

const row = (id: string, content: string, i: number, extra: Partial<ScriptElement> = {}): ScriptElement => ({
  id, script_id: 's', element_type: 'action', content, sort_order: i, scene_number: null, revision_color: 'white',
  is_revised: false, is_omitted: false, scene_status: null, metadata: {}, created_by: null, last_edited_by: null,
  created_at: '', updated_at: '', ...extra,
} as ScriptElement);

describe('store bridge', () => {
  it('only scripts in dual or log mode use the op log', () => {
    expect(usesOpLog({ sync_mode: 'legacy' })).toBe(false);
    expect(usesOpLog({})).toBe(false);
    expect(usesOpLog({ sync_mode: 'dual' })).toBe(true);
    expect(usesOpLog({ sync_mode: 'log' })).toBe(true);
  });

  it('turns row snapshots (undo, reorder) into ops and back', async () => {
    const srv = server();
    const c = new ScriptSyncClient('web', srv.t, () => crypto.randomUUID());
    const a = [row('a', 'INT. CAFE', 0, { element_type: 'scene_heading' }), row('b', 'Mai sits.', 1), row('c', 'Rain.', 2)];
    diffIntoClient(c, [], a);
    await c.sync();
    const b = [a[0], row('c', 'Rain falls.', 1), row('b', 'Mai sits.', 2), row('d', 'Robert enters.', 3)];
    diffIntoClient(c, a, b);
    await c.sync();
    expect(ordered(srv.state.elements.values()).map((e) => e.content)).toEqual(['INT. CAFE', 'Rain falls.', 'Mai sits.', 'Robert enters.']);
    const rows = rowsFromClient(c, 's', b);
    expect(rows.map((r) => [r.id, r.sort_order])).toEqual([['a', 0], ['c', 1], ['b', 2], ['d', 3]]);
    expect(rows[0]).toBe(b[0]); // unchanged rows keep their identity, so the editor doesn't re-render them
    diffIntoClient(c, b, [b[0], b[2]]);
    await c.sync();
    expect(ordered(srv.state.elements.values()).map((e) => e.id)).toEqual(['a', 'b']);
  });

  it('carries type changes as attributes', async () => {
    const srv = server();
    const c = new ScriptSyncClient('web', srv.t, () => crypto.randomUUID());
    const a = [row('a', 'MAI', 0)];
    diffIntoClient(c, [], a);
    await c.sync();
    diffIntoClient(c, a, [row('a', 'MAI', 0, { element_type: 'character' })]);
    await c.sync();
    expect(srv.state.elements.get('a')!.element_type).toBe('character');
  });
});

import { describe, it, expect } from 'vitest';
import { applyOps, replay, ordered, type ScriptState } from '@/lib/sync/engine';
import { keyBetween } from '@/lib/sync/keys';
import type { ScriptOp, SyncElement } from '@/lib/sync/ops';

let n = 0;
const ctx = (client = 'dev-a') => ({ client_id: client, user_id: 'u1', newId: () => `copy-${++n}` });
const fresh = (): ScriptState => ({ head: 0, elements: new Map(), tombstones: new Map(), seen: new Set() });
const ins = (id: string, key: string, content = '', type: SyncElement['element_type'] = 'action'): ScriptOp =>
  ({ kind: 'insert', op_id: `ins-${id}`, element_id: id, sort_key: key, fields: { element_type: type, content } });

function seeded() {
  const s = fresh();
  applyOps(s, [ins('a', 'V', 'Mai walks into the cafe.'), ins('b', 'k', 'She orders tea.')], ctx());
  return s;
}

describe('applyOps', () => {
  it('assigns sequence numbers and revisions in order', () => {
    const s = fresh();
    const out = applyOps(s, [ins('a', 'V', 'x'), ins('b', 'k', 'y')], ctx());
    expect(out.results.map((r) => r.seq)).toEqual([1, 2]);
    expect(s.head).toBe(2);
    expect(s.elements.get('b')!.rev).toBe(2);
    expect(out.logged.map((l) => l.seq)).toEqual([1, 2]);
  });

  it('treats a retried op as a no-op', () => {
    const s = seeded();
    const out = applyOps(s, [ins('a', 'V', 'again')], ctx());
    expect(out.results[0]).toMatchObject({ status: 'noop', reason: 'duplicate' });
    expect(s.head).toBe(2);
  });

  it('rejects malformed ops without changing anything', () => {
    const s = seeded();
    const out = applyOps(s, [
      { kind: 'insert', op_id: 'x1', element_id: 'z', sort_key: 'a0', fields: { element_type: 'action', content: '' } },
      { kind: 'insert', op_id: 'x2', element_id: 'z', sort_key: 'a', fields: { element_type: 'Nope!' as never, content: '' } },
      { kind: 'edit', op_id: 'x3', element_id: 'a', base_rev: 1 },
      { kind: 'edit', op_id: 'x4', element_id: 'ghost', base_rev: 0, content: 'hi' },
    ], ctx());
    expect(out.results.map((r) => r.status)).toEqual(['rejected', 'rejected', 'rejected', 'rejected']);
    expect(s.head).toBe(2);
  });

  it('applies an edit based on the current revision', () => {
    const s = seeded();
    const out = applyOps(s, [{ kind: 'edit', op_id: 'e1', element_id: 'a', base_rev: 1, content: 'Mai runs into the cafe.' }], ctx());
    expect(out.results[0].status).toBe('applied');
    expect(s.elements.get('a')!.content).toBe('Mai runs into the cafe.');
    expect(s.elements.get('a')!.rev).toBe(3);
  });

  it('merges a stale edit to different words', () => {
    const s = seeded();
    applyOps(s, [{ kind: 'edit', op_id: 'e1', element_id: 'a', base_rev: 1, content: 'Mai runs into the cafe.' }], ctx('dev-a'));
    const out = applyOps(s, [{ kind: 'edit', op_id: 'e2', element_id: 'a', base_rev: 1, base_content: 'Mai walks into the cafe.', content: 'Mai walks into the empty cafe.' }], ctx('dev-b'));
    expect(out.results[0].status).toBe('merged');
    expect(s.elements.get('a')!.content).toBe('Mai runs into the empty cafe.');
  });

  it('keeps both versions when a stale edit clashes', () => {
    const s = seeded();
    applyOps(s, [{ kind: 'edit', op_id: 'e1', element_id: 'a', base_rev: 1, content: 'Mai runs into the cafe.' }], ctx('dev-a'));
    const out = applyOps(s, [{ kind: 'edit', op_id: 'e2', element_id: 'a', base_rev: 1, base_content: 'Mai walks into the cafe.', content: 'Mai crawls into the cafe.' }], ctx('dev-b'));
    const r = out.results[0];
    expect(r.status).toBe('conflict');
    const copy = s.elements.get(r.conflict_element_id!)!;
    expect(s.elements.get('a')!.content).toBe('Mai runs into the cafe.');
    expect(copy.content).toBe('Mai crawls into the cafe.');
    expect(copy.metadata?.sync_conflict).toMatchObject({ kind: 'text', of: 'a', client_id: 'dev-b' });
    expect(s.elements.get('a')!.metadata?.sync_conflict).toMatchObject({ kind: 'text', of: copy.id });
    // The copy sits right after the original, before the next line
    expect(ordered(s.elements.values()).map((e) => e.id)).toEqual(['a', copy.id, 'b']);
    expect(out.logged.map((l) => l.kind)).toEqual(['edit', 'conflict_copy']);
  });

  it('brings back a deleted element when it was edited offline', () => {
    const s = seeded();
    applyOps(s, [{ kind: 'delete', op_id: 'd1', element_id: 'b', base_rev: 2 }], ctx('dev-a'));
    expect(s.elements.has('b')).toBe(false);
    const out = applyOps(s, [{ kind: 'edit', op_id: 'e1', element_id: 'b', base_rev: 2, base_content: 'She orders tea.', content: 'She orders coffee.' }], ctx('dev-b'));
    expect(out.results[0].status).toBe('conflict');
    expect(s.elements.get('b')).toMatchObject({ content: 'She orders coffee.', sort_key: 'k' });
    expect(s.elements.get('b')!.metadata?.sync_conflict).toMatchObject({ kind: 'deleted_elsewhere' });
  });

  it('does not delete an element someone edited since', () => {
    const s = seeded();
    applyOps(s, [{ kind: 'edit', op_id: 'e1', element_id: 'b', base_rev: 2, content: 'She orders coffee.' }], ctx('dev-a'));
    const out = applyOps(s, [{ kind: 'delete', op_id: 'd1', element_id: 'b', base_rev: 2 }], ctx('dev-b'));
    expect(out.results[0].status).toBe('conflict');
    expect(s.elements.get('b')!.content).toBe('She orders coffee.');
  });

  it('moves are last write wins', () => {
    const s = seeded();
    applyOps(s, [{ kind: 'move', op_id: 'm1', element_id: 'a', sort_key: 'z' }], ctx());
    expect(ordered(s.elements.values()).map((e) => e.id)).toEqual(['b', 'a']);
  });

  it('reports net upserts and deletes for the batch', () => {
    const s = seeded();
    const out = applyOps(s, [ins('c', 'r', 'tmp'), { kind: 'delete', op_id: 'd', element_id: 'c', base_rev: 3 }, { kind: 'edit', op_id: 'e', element_id: 'a', base_rev: 1, content: 'z' }], ctx());
    expect([...out.upserts.keys()]).toEqual(['a']);
    expect([...out.deletes.keys()]).toEqual(['c']);
  });
});

// Airplane-mode matrix: two devices start from the same script, go offline, edit
// at random, reconnect in either order. Every device must end up with the
// server's state, and no edit's words may vanish.
describe('offline sync simulation', () => {
  function rng(seed: number) {
    return () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  }
  const WORDS = ['Mai', 'Robert', 'Pia', 'Sara', 'cafe', 'party', 'mask', 'rain', 'looks', 'away', 'laughs', 'door'];

  function device(name: string, base: Map<string, SyncElement>) {
    const local = new Map(base);
    const ops: ScriptOp[] = [];
    let k = 0;
    return {
      local, ops,
      act(r: () => number) {
        const els = ordered(local.values());
        const roll = r();
        if (roll < 0.5 && els.length) {
          const el = els[Math.floor(r() * els.length)];
          const words = el.content.split(' ');
          words[Math.floor(r() * words.length)] = WORDS[Math.floor(r() * WORDS.length)];
          const pending = ops.find((o) => o.kind === 'edit' && o.element_id === el.id) as Extract<ScriptOp, { kind: 'edit' }> | undefined;
          const content = words.join(' ');
          if (pending) pending.content = content; // queue keeps one edit per element, base stays the first-seen rev
          else ops.push({ kind: 'edit', op_id: `${name}-${++k}`, element_id: el.id, base_rev: el.rev, base_content: el.content, content });
          local.set(el.id, { ...el, content });
        } else if (roll < 0.8) {
          const i = Math.floor(r() * (els.length + 1));
          const key = keyBetween(els[i - 1]?.sort_key ?? null, els[i]?.sort_key ?? null);
          const id = `${name}-el-${++k}`;
          const content = `${WORDS[Math.floor(r() * WORDS.length)]} enters.`;
          ops.push({ kind: 'insert', op_id: `${name}-${k}`, element_id: id, sort_key: key, fields: { element_type: 'action', content } });
          local.set(id, { id, sort_key: key, rev: 0, element_type: 'action', content });
        } else if (els.length > 1) {
          const el = els[Math.floor(r() * els.length)];
          if (ops.some((o) => o.element_id === el.id)) return;
          ops.push({ kind: 'delete', op_id: `${name}-${++k}`, element_id: el.id, base_rev: el.rev });
          local.delete(el.id);
        }
      },
    };
  }

  for (let seed = 1; seed <= 300; seed++) {
    it(`seed ${seed} converges without losing an edit`, () => {
      const r = rng(seed);
      const server = fresh();
      const start: ScriptOp[] = Array.from({ length: 6 }, (_, i) => ins(`s${i}`, 'ABCDEF'[i], 'Mai looks at the rain and laughs'));
      applyOps(server, start, ctx('seed'));
      const snapshot = new Map(server.elements);
      const a = device('a', snapshot);
      const b = device('b', snapshot);
      const steps = 3 + Math.floor(r() * 10);
      for (let i = 0; i < steps; i++) (r() < 0.5 ? a : b).act(r);

      const order = r() < 0.5 ? [a, b] : [b, a];
      const rows = [];
      for (const [i, d] of order.entries()) {
        for (const op of d.ops) {
          const out = applyOps(server, [op], ctx(i ? 'second' : 'first'));
          rows.push(...out.logged);
          const res = out.results[0];
          expect(res.status).not.toBe('rejected');
          // Never lose words: an applied or conflicting edit's text is on the server as sent.
          if (op.kind === 'edit' && (res.status === 'applied' || res.status === 'conflict')) {
            const texts = [...server.elements.values()].map((e) => e.content);
            expect(texts).toContain(op.content);
          }
          if (op.kind === 'insert') expect(server.elements.has(op.element_id)).toBe(true);
        }
      }

      // Both devices replay the log from the snapshot and match the server.
      for (const d of [a, b]) {
        const mine = replay(snapshot, rows);
        expect(ordered(mine.values())).toEqual(ordered(server.elements.values()));
        void d;
      }
    });
  }
});

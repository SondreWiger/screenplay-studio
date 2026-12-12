// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { freshDb, as, U, SCRIPT, EL } from './harness';
import { legacySortKey, keyBetween } from '@/lib/sync/keys';

let db: PGlite;
beforeEach(async () => { db = await freshDb(); });

const one = async <T = Record<string, unknown>>(sql: string, args: unknown[] = []) => (await db.query<T>(sql, args)).rows[0];
const all = async <T = Record<string, unknown>>(sql: string, args: unknown[] = []) => (await db.query<T>(sql, args)).rows;

function commit(head: number, logged: unknown[], upserts: unknown[] = [], deletes: unknown[] = []) {
  return db.query(`SELECT sync_commit_ops($1, $2, 'test-device', $3::jsonb, $4::jsonb, $5::jsonb) AS head`,
    [SCRIPT, head, JSON.stringify(logged), JSON.stringify(upserts), JSON.stringify(deletes)]);
}

describe('script op log migration', () => {
  it('backfills sort keys that match the TS function', async () => {
    const rows = await all<{ sort_order: number; sort_key: string }>(`SELECT sort_order, sort_key FROM script_elements ORDER BY sort_order`);
    expect(rows.map((r) => r.sort_key)).toEqual(rows.map((r) => legacySortKey(r.sort_order)));
    for (const n of [-1, 0, 1, 3.5, 2.25, 1.1, 62, 999, 123456]) {
      const r = await one<{ k: string }>(`SELECT sps_legacy_sort_key($1) AS k`, [n]);
      expect(r.k).toBe(legacySortKey(n));
    }
  });

  it('logs row writes from old clients (dual-write)', async () => {
    await as(db, U.writer);
    await db.query(`UPDATE script_elements SET content = 'Mai storms in.' WHERE id = $1`, [EL[1]]);
    await db.query(`INSERT INTO script_elements (id, script_id, element_type, content, sort_order) VALUES ('30000000-0000-0000-0000-000000000009', $1, 'action', 'New line.', 3)`, [SCRIPT]);
    await db.query(`DELETE FROM script_elements WHERE id = $1`, [EL[2]]);
    const ops = await all<{ seq: number; kind: string; element_id: string; user_id: string }>(`SELECT seq, kind, element_id, user_id FROM script_ops ORDER BY seq`);
    expect(ops.map((o) => [Number(o.seq), o.kind])).toEqual([[1, 'legacy_upsert'], [2, 'legacy_upsert'], [3, 'legacy_delete']]);
    expect(ops[0].user_id).toBe(U.writer);
    expect(Number((await one<{ op_head: number }>(`SELECT op_head FROM scripts`)).op_head)).toBe(3);
    expect(Number((await one<{ rev: number }>(`SELECT rev FROM script_elements WHERE id = $1`, [EL[1]])).rev)).toBe(1);
    const tomb = await one<{ fields: { content: string } }>(`SELECT fields FROM script_element_tombstones WHERE element_id = $1`, [EL[2]]);
    expect(tomb.fields.content).toBe('She orders tea.');
  });

  it('logs an upsert of an existing row once', async () => {
    await db.query(`INSERT INTO script_elements (id, script_id, element_type, content, sort_order) VALUES ($1, $2, 'action', 'Mai runs in.', 1)
      ON CONFLICT (id) DO UPDATE SET content = EXCLUDED.content, sort_order = EXCLUDED.sort_order`, [EL[1], SCRIPT]);
    expect((await all(`SELECT * FROM script_ops`)).length).toBe(1);
  });

  it('skips no-op updates and keeps the order on content edits with a stale sort_order', async () => {
    await db.query(`UPDATE script_elements SET updated_at = now() WHERE id = $1`, [EL[0]]);
    expect((await all(`SELECT * FROM script_ops`)).length).toBe(0);
    await db.query(`UPDATE script_elements SET content = 'x', sort_order = 99 WHERE id = $1`, [EL[0]]);
    const r = await one<{ sort_order: number; sort_key: string }>(`SELECT sort_order, sort_key FROM script_elements WHERE id = $1`, [EL[0]]);
    expect(r.sort_order).toBe(0);
    expect(r.sort_key).toBe(legacySortKey(0));
    await db.query(`UPDATE script_elements SET sort_order = 7 WHERE id = $1`, [EL[0]]);
    expect((await one<{ sort_key: string }>(`SELECT sort_key FROM script_elements WHERE id = $1`, [EL[0]])).sort_key).toBe(legacySortKey(7));
  });

  it('commits a batch: log rows, upserts, deletes, renumbered sort_order', async () => {
    await as(db, U.writer);
    const newId = '30000000-0000-0000-0000-000000000004';
    const between = keyBetween(legacySortKey(0), legacySortKey(1));
    const res = await commit(0, [
      { seq: 1, op_id: 'op-1', kind: 'insert', element_id: newId, status: 'applied', element: { id: newId } },
      { seq: 2, op_id: 'op-2', kind: 'delete', element_id: EL[2], status: 'applied', element: null },
    ], [
      { id: newId, sort_key: between, rev: 1, element_type: 'action', content: 'Rain outside.' },
    ], [
      { id: EL[2], rev: 2, sort_key: legacySortKey(2), fields: { element_type: 'action', content: 'She orders tea.' } },
    ]);
    expect(Number((res.rows[0] as { head: number }).head)).toBe(2);
    const rows = await all<{ id: string; sort_order: number }>(`SELECT id, sort_order FROM script_elements ORDER BY sort_order`);
    expect(rows.map((r) => r.id)).toEqual([EL[0], newId, EL[1]]);
    expect(rows.map((r) => r.sort_order)).toEqual([1, 2, 3]);
    // The renumber and the commit itself are not logged twice by the trigger
    expect((await all(`SELECT * FROM script_ops`)).length).toBe(2);
    expect((await all(`SELECT * FROM script_element_tombstones`)).length).toBe(1);
  });

  it('refuses a stale head, a sequence gap, a viewer and a stranger', async () => {
    await as(db, U.writer);
    await expect(commit(5, [{ seq: 6, op_id: 'a', kind: 'move', element_id: EL[0], status: 'applied', element: {} }])).rejects.toThrow(/stale_head/);
    await expect(commit(0, [{ seq: 2, op_id: 'a', kind: 'move', element_id: EL[0], status: 'applied', element: {} }])).rejects.toThrow(/sequence gap/);
    await as(db, U.viewer);
    await expect(commit(0, [])).rejects.toThrow(/not allowed/);
    await as(db, U.stranger);
    await expect(commit(0, [])).rejects.toThrow(/not allowed/);
  });

  it('refuses a duplicate op_id', async () => {
    await as(db, U.writer);
    await commit(0, [{ seq: 1, op_id: 'same', kind: 'move', element_id: EL[0], status: 'applied', element: {} }]);
    await expect(commit(1, [{ seq: 2, op_id: 'same', kind: 'move', element_id: EL[0], status: 'applied', element: {} }])).rejects.toThrow();
  });
});

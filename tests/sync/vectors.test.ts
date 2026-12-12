// @vitest-environment node
/**
 * Shared test vectors for the Swift and Kotlin sync clients. Their sort keys
 * must be byte-identical to these, or two devices would order scenes
 * differently. Regenerate with UPDATE_VECTORS=1 npx vitest run tests/sync/vectors.test.ts
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { keyBetween, keysBetween, legacySortKey } from '@/lib/sync/keys';
import { applyOps, type ScriptState } from '@/lib/sync/engine';

const FILE = join(__dirname, '../../docs/sync-vectors.json');

function build() {
  let seed = 7;
  const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const keys: string[] = [];
  const between: Array<[string | null, string | null, string]> = [];
  for (let i = 0; i < 400; i++) {
    const at = Math.floor(rand() * (keys.length + 1));
    const a = at > 0 ? keys[at - 1] : null;
    const b = at < keys.length ? keys[at] : null;
    const k = keyBetween(a, b);
    between.push([a, b, k]);
    keys.splice(at, 0, k);
  }
  for (let i = 0, a: string | null = null; i < 60; i++) { const k = keyBetween(a, null); between.push([a, null, k]); a = k; }
  for (let i = 0, b: string | null = null; i < 60; i++) { const k = keyBetween(null, b); between.push([null, b, k]); b = k; }
  const many: Array<[string | null, string | null, number, string[]]> = [
    [null, null, 10, keysBetween(null, null, 10)],
    ['1', '2', 7, keysBetween('1', '2', 7)],
    ['100001', '100002', 25, keysBetween('100001', '100002', 25)],
  ];
  const orders = [0, 1, 2, 3.5, 3.25, 3.125, 10, 61, 62, 63, 999, 1000.75, 3843, 238327, -1, -0.5, -62, 1e6, 2.0000001, 7.999, -916132832];
  const legacy = orders.map((o) => [o, legacySortKey(o)] as [number, string]);
  // A server answer with every op status, for the clients' JSON decoders.
  const state: ScriptState = { head: 0, elements: new Map(), tombstones: new Map(), seen: new Set() };
  let n = 0;
  const ctx = { client_id: 'ios-test', user_id: 'u1', newId: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` };
  applyOps(state, [
    { kind: 'insert', op_id: 'a', element_id: 'e1', sort_key: 'V', fields: { element_type: 'scene_heading', content: 'INT. CAFE - DAY', scene_number: '12A' } },
    { kind: 'insert', op_id: 'b', element_id: 'e2', sort_key: 'k', fields: { element_type: 'dialogue', content: 'I never liked masks.' } },
  ], ctx);
  applyOps(state, [{ kind: 'edit', op_id: 'c', element_id: 'e2', base_rev: 2, content: 'I always liked masks.' }], ctx);
  const res = applyOps(state, [
    { kind: 'edit', op_id: 'd', element_id: 'e2', base_rev: 2, base_content: 'I never liked masks.', content: 'I secretly liked masks.' },
    { kind: 'move', op_id: 'e', element_id: 'e1', sort_key: 'x' },
    { kind: 'delete', op_id: 'f', element_id: 'e1', base_rev: 5 },
    { kind: 'edit', op_id: 'a', element_id: 'e1', base_rev: 0, content: 'dup' },
    { kind: 'move', op_id: 'g', element_id: 'e9', sort_key: 'bad0' },
  ], ctx);
  const push = { head: state.head, results: res.results, ops: res.logged, more: false };
  return { between, many, legacy, push };
}

describe('sync vectors', () => {
  it('docs/sync-vectors.json matches the TypeScript implementation', () => {
    const v = build();
    if (process.env.UPDATE_VECTORS) writeFileSync(FILE, JSON.stringify(v) + '\n');
    expect(JSON.parse(readFileSync(FILE, 'utf8'))).toEqual(v);
  });
});

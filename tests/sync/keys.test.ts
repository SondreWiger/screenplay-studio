import { describe, it, expect } from 'vitest';
import { keyBetween, keysBetween, isValidKey, legacySortKey, compareKeys } from '@/lib/sync/keys';

describe('fractional sort keys', () => {
  it('makes a key between two keys, and at either end', () => {
    const a = keyBetween(null, null);
    const b = keyBetween(a, null);
    const z = keyBetween(null, a);
    const m = keyBetween(a, b);
    expect(compareKeys(z, a)).toBe(-1);
    expect(compareKeys(a, m)).toBe(-1);
    expect(compareKeys(m, b)).toBe(-1);
    [a, b, z, m].forEach((k) => expect(isValidKey(k)).toBe(true));
  });

  it('keeps finding room when inserting at the same spot many times', () => {
    let lo = keyBetween(null, null);
    const hi = keyBetween(lo, null);
    for (let i = 0; i < 500; i++) {
      const k = keyBetween(lo, hi);
      expect(lo < k && k < hi).toBe(true);
      lo = k;
    }
    expect(lo.length).toBeLessThan(120);
  });

  it('refuses out-of-order and invalid keys', () => {
    expect(() => keyBetween('b', 'a')).toThrow();
    expect(() => keyBetween('a', 'a')).toThrow();
    expect(() => keyBetween('a0', null)).toThrow();
  });

  it('spreads n keys evenly without growing long', () => {
    const ks = keysBetween(null, null, 3000);
    expect(new Set(ks).size).toBe(3000);
    for (let i = 1; i < ks.length; i++) expect(ks[i - 1] < ks[i]).toBe(true);
    expect(Math.max(...ks.map((k) => k.length))).toBeLessThanOrEqual(4);
  });

  it('legacy sort_order keys sort like the integers', () => {
    const orders = [-5, -0.5, 0, 0.25, 1, 1.5, 1.75, 2, 2.0001, 9, 10, 61, 62, 63, 999, 1000, 123456];
    const ks = orders.map(legacySortKey);
    ks.forEach((k) => expect(isValidKey(k)).toBe(true));
    for (let i = 1; i < ks.length; i++) expect(ks[i - 1] < ks[i]).toBe(true);
    // Room for a log insert between two legacy rows
    const between = keyBetween(legacySortKey(1), legacySortKey(2));
    expect(legacySortKey(1) < between && between < legacySortKey(2)).toBe(true);
  });

  it('matches the database function for pinned values', () => {
    // Same values are asserted in supabase/tests/sync.sql
    expect(legacySortKey(0)).toBe('1');
    expect(legacySortKey(1)).toBe('100001');
    expect(legacySortKey(62)).toBe('10001');
    expect(legacySortKey(-1)).toBe('0zzzzz');
    expect(legacySortKey(3.5)).toBe('100003V');
  });
});

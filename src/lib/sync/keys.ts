/**
 * Fractional sort keys for script elements.
 *
 * Every element carries a `sort_key` string. Order is plain byte order (the
 * column is `COLLATE "C"`), ties broken by element id. Inserting between two
 * elements makes a key between theirs, so two people adding scenes never
 * renumber each other's lines. Same algorithm on web, iOS and Android.
 *
 * Digits are 0-9A-Za-z, which is already ASCII order. A key never ends in '0',
 * so there is always room between two keys.
 */

export const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const BASE = DIGITS.length;

function digit(c: string): number {
  const i = DIGITS.indexOf(c);
  if (i < 0) throw new Error(`Invalid sort key digit "${c}"`);
  return i;
}

export function isValidKey(k: string): boolean {
  return k.length > 0 && !k.endsWith('0') && k.split('').every((c) => DIGITS.includes(c));
}

/** Byte-order comparison, matching Postgres `COLLATE "C"`. */
export function compareKeys(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function midpoint(a: string, b: string | null): string {
  if (b !== null) {
    let n = 0;
    while ((a[n] || '0') === b[n]) n++;
    if (n > 0) return b.slice(0, n) + midpoint(a.slice(n), b.slice(n));
  }
  const da = a ? digit(a[0]) : 0;
  const db = b !== null ? digit(b[0]) : BASE;
  if (db - da > 1) return DIGITS[Math.round((da + db) / 2)];
  if (b !== null && b.length > 1) return b.slice(0, 1);
  return DIGITS[da] + midpoint(a.slice(1), null);
}

/**
 * A key strictly between `a` and `b`. `null` means the start or end of the
 * script. Throws when a >= b, which means the caller's order is broken.
 */
export function keyBetween(a: string | null, b: string | null): string {
  if (a !== null && !isValidKey(a)) throw new Error(`Invalid sort key "${a}"`);
  if (b !== null && !isValidKey(b)) throw new Error(`Invalid sort key "${b}"`);
  if (a !== null && b !== null && a >= b) throw new Error(`Sort keys out of order: "${a}" >= "${b}"`);
  return midpoint(a ?? '', b);
}

/** `n` keys, in order, strictly between `a` and `b`. */
export function keysBetween(a: string | null, b: string | null, n: number): string[] {
  if (n <= 0) return [];
  if (n === 1) return [keyBetween(a, b)];
  const mid = keyBetween(a, b);
  const left = Math.floor((n - 1) / 2);
  return [...keysBetween(a, mid, left), mid, ...keysBetween(mid, b, n - 1 - left)];
}

/**
 * The key for a legacy integer `sort_order`. Fixed width, so it sorts like the
 * integer it came from. The database's `sps_legacy_sort_key()` is the same
 * function; tests pin them together.
 */
export function legacySortKey(sortOrder: number): string {
  let n = Math.trunc(sortOrder) + BASE ** 5; // room for negative orders
  if (n < 1) n = 1;
  let s = '';
  for (let i = 0; i < 6; i++) {
    s = DIGITS[n % BASE] + s;
    n = Math.floor(n / BASE);
  }
  s = s.replace(/0+$/, '');
  return s || '1';
}

/**
 * Three-way text merge for one script element.
 *
 * Two devices edit the same line offline. We have the text both started from
 * (base), the server's current text (ours) and the incoming text (theirs).
 * Changes are found word by word. Changes to different words merge; changes to
 * the same words, or two insertions at the same spot, are a conflict and the
 * caller keeps both versions. Never a silent overwrite.
 */

export type MergeResult =
  | { clean: true; text: string }
  | { clean: false; ours: string; theirs: string };

/** Words, runs of whitespace and inline tags (<b>, </i>) are tokens. */
export function tokenize(s: string): string[] {
  return s.match(/<[^>]*>|\s+|[^\s<]+|</g) ?? [];
}

interface Hunk { start: number; end: number; tokens: string[] }

/** Longest common subsequence of a and b, as matched index pairs. */
function lcsPairs(a: string[], b: string[]): Array<[number, number]> {
  let pre = 0;
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;
  const A = a.slice(pre, a.length - suf);
  const B = b.slice(pre, b.length - suf);
  const n = A.length, m = B.length;
  const pairs: Array<[number, number]> = [];
  for (let i = 0; i < pre; i++) pairs.push([i, i]);
  if (n && m) {
    if (n * m > 4_000_000) throw new Error('too large');
    const w = m + 1;
    const dp = new Uint32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        dp[i * w + j] = A[i] === B[j] ? dp[(i + 1) * w + j + 1] + 1 : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1]);
    let i = 0, j = 0;
    while (i < n && j < m) {
      if (A[i] === B[j]) { pairs.push([pre + i, pre + j]); i++; j++; }
      else if (dp[(i + 1) * w + j] >= dp[i * w + j + 1]) i++;
      else j++;
    }
  }
  for (let k = 0; k < suf; k++) pairs.push([a.length - suf + k, b.length - suf + k]);
  return pairs;
}

/** The edits that turn base into side, as replacements of base ranges. */
function hunks(base: string[], side: string[]): Hunk[] {
  const out: Hunk[] = [];
  let bi = 0, si = 0;
  for (const [i, j] of [...lcsPairs(base, side), [base.length, side.length] as [number, number]]) {
    if (i > bi || j > si) out.push({ start: bi, end: i, tokens: side.slice(si, j) });
    bi = i + 1; si = j + 1;
  }
  return out;
}

function same(a: Hunk, b: Hunk) {
  return a.start === b.start && a.end === b.end && a.tokens.join('') === b.tokens.join('');
}

/** Do two hunks from different sides touch the same base text or insertion point? */
function clash(a: Hunk, b: Hunk) {
  if (a.start < b.end && b.start < a.end) return true; // overlapping ranges
  if (a.start === b.start) return true; // same insertion point, or insertion at the start of a replacement
  if (a.start === a.end && a.start > b.start && a.start < b.end) return true;
  if (b.start === b.end && b.start > a.start && b.start < a.end) return true;
  return false;
}

export function merge3(base: string, ours: string, theirs: string): MergeResult {
  if (ours === theirs) return { clean: true, text: ours };
  if (base === ours) return { clean: true, text: theirs };
  if (base === theirs) return { clean: true, text: ours };
  const b = tokenize(base);
  let ho: Hunk[], ht: Hunk[];
  try {
    ho = hunks(b, tokenize(ours));
    ht = hunks(b, tokenize(theirs));
  } catch {
    return { clean: false, ours, theirs };
  }
  const all: Hunk[] = [];
  for (const h of ho) {
    const twin = ht.find((t) => same(t, h));
    if (!twin && ht.some((t) => clash(t, h))) return { clean: false, ours, theirs };
    all.push(h);
  }
  for (const h of ht) if (!ho.some((o) => same(o, h))) all.push(h);
  all.sort((x, y) => x.start - y.start || x.end - y.end);
  const out: string[] = [];
  let pos = 0;
  for (const h of all) {
    out.push(...b.slice(pos, h.start), ...h.tokens);
    pos = h.end;
  }
  out.push(...b.slice(pos));
  return { clean: true, text: out.join('') };
}

/**
 * Production lock (rule 2 of 4.0): what a production office expects.
 *
 * Locking freezes scene numbers and page breaks. After that:
 * - a new scene gets an A-number between its neighbours (12A, 12B, A13…),
 * - text that no longer fits its page flows onto A-pages (34A, 34B),
 * - pages that empty out merge their labels (34-35),
 * - a cut scene stays as OMITTED,
 * - changes carry the colour of the current revision set and an asterisk,
 *   and only changed pages are printed.
 *
 * All pure: the server runs it with the one pager (paginate.ts).
 */
import { paginate, type Page, type PagerElement, type Continuation } from './paginate';
import { FINAL_DRAFT_LETTER, type PageLayout } from './layout';
import { plainText } from './wrap';

// Revision colours -----------------------------------------------------------

/** The standard sequence after the white lock. Then it repeats as Double White, Double Blue… */
export const REVISION_SEQUENCE = ['white', 'blue', 'pink', 'yellow', 'green', 'goldenrod', 'buff', 'salmon', 'cherry'] as const;
export type SequenceColor = (typeof REVISION_SEQUENCE)[number];

export interface RevisionSet {
  /** 0 is the locked white draft, 1 the first blue pages… */
  number: number;
  color: SequenceColor;
  /** 1 for the first pass of colours, 2 for "Double", 3 for "Triple". */
  pass: number;
  label: string;
}

const PASS_NAMES = ['', '', 'Double ', 'Triple ', 'Quadruple '];

export function revisionSet(n: number): RevisionSet {
  const color = REVISION_SEQUENCE[n % REVISION_SEQUENCE.length];
  const pass = Math.floor(n / REVISION_SEQUENCE.length) + 1;
  const name = color === 'goldenrod' ? 'Goldenrod' : color[0].toUpperCase() + color.slice(1);
  const prefix = PASS_NAMES[pass] ?? `${pass}x `;
  return { number: n, color, pass, label: n === 0 ? 'White (locked)' : `${prefix}${name}` };
}

// Scene numbers --------------------------------------------------------------

/**
 * A locked scene number: optional prefix letters (inserted before), digits,
 * optional suffix letters (inserted after). Order: 12 < A12A < 12A < 12B < A13 < 13.
 */
interface SceneNo { prefix: string; num: number; suffix: string }

const SCENE_RE = /^([A-Z]*)(\d+)([A-Z]*)$/;
// I and O look like 1 and 0 on a call sheet.
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

export function parseSceneNumber(s: string): SceneNo | null {
  const m = SCENE_RE.exec(s.trim().toUpperCase());
  return m ? { prefix: m[1], num: Number(m[2]), suffix: m[3] } : null;
}

function letterCmp(a: string, b: string) {
  return a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
}

export function compareSceneNumbers(a: string, b: string): number {
  const x = parseSceneNumber(a), y = parseSceneNumber(b);
  if (!x || !y) return a < b ? -1 : a > b ? 1 : 0;
  if (x.num !== y.num) return x.num - y.num;
  const s = letterCmp(x.suffix, y.suffix);
  if (s) return s;
  if (!x.prefix !== !y.prefix) return x.prefix ? -1 : 1; // "before 12A" comes before 12A
  return letterCmp(x.prefix, y.prefix);
}

function letterSeq(): string[] {
  const one = LETTERS.split('');
  return [...one, ...one.flatMap((a) => one.map((b) => a + b))];
}
const SEQ = letterSeq();

/**
 * The number for a scene inserted after `prev` and before `next` (null at
 * either end) in a locked script. Prefers a suffix on the scene before (12A),
 * then a prefix on the scene after (A13).
 */
export function insertSceneNumber(prev: string | null, next: string | null, taken: Iterable<string> = []): string {
  const used = new Set(Array.from(taken, (t) => t.toUpperCase()));
  const ok = (c: string) => !used.has(c) && (!prev || compareSceneNumbers(prev, c) < 0) && (!next || compareSceneNumbers(c, next) < 0);
  const p = prev ? parseSceneNumber(prev) : null;
  const n = next ? parseSceneNumber(next) : null;
  if (p && !p.prefix) for (const l of SEQ) if (letterCmp(l, p.suffix) > 0 && ok(`${p.num}${l}`)) return `${p.num}${l}`;
  if (p && p.prefix) for (const l of SEQ) if (letterCmp(l, p.prefix) > 0 && ok(`${l}${p.num}${p.suffix}`)) return `${l}${p.num}${p.suffix}`;
  if (n) for (const l of SEQ) if (ok(`${l}${n.num}${n.suffix}`)) return `${l}${n.num}${n.suffix}`;
  if (!p && !n) return '1';
  throw new Error(`No scene number fits between ${prev} and ${next}`);
}

/** Number every scene 1, 2, 3… (unlocked scripts). */
export function numberScenes<T extends { type: string; sceneNumber?: string | null }>(els: T[]): T[] {
  let n = 0;
  return els.map((e) => (e.type === 'scene_heading' ? { ...e, sceneNumber: String(++n) } : e));
}

/** Locked numbering: keep every number, give new scenes A-numbers. */
export function numberLockedScenes<T extends { type: string; sceneNumber?: string | null }>(els: T[]): T[] {
  const out = els.map((e) => ({ ...e }));
  const heads = out.filter((e) => e.type === 'scene_heading');
  const taken = heads.map((h) => h.sceneNumber).filter((s): s is string => !!s);
  heads.forEach((h, i) => {
    if (h.sceneNumber) return;
    const prev = heads.slice(0, i).reverse().find((x) => x.sceneNumber)?.sceneNumber ?? null;
    const next = heads.slice(i + 1).find((x) => x.sceneNumber)?.sceneNumber ?? null;
    h.sceneNumber = insertSceneNumber(prev, next, taken);
    taken.push(h.sceneNumber);
  });
  return out;
}

// Locked pages ---------------------------------------------------------------

/** Where a locked page starts. Stored on the script when it is locked. */
export interface LockedPage {
  label: string;
  /** First element on the page, and the offset into its text when the page opens mid-element. */
  elementId: string;
  offset: number;
  /** Cue repeated at the top when the page continues a speech. */
  cue?: string;
}

function startOf(p: Page): Omit<LockedPage, 'label'> | null {
  if (p.continues) return { elementId: p.continues.elementId, offset: p.continues.offset, ...(p.continues.cue ? { cue: p.continues.cue } : {}) };
  const first = p.startIds[0];
  return first ? { elementId: first, offset: 0 } : null;
}

/** Page starts at the moment of locking. */
export function lockPages(elements: PagerElement[], layout: PageLayout = FINAL_DRAFT_LETTER): LockedPage[] {
  return paginate(elements, layout).pages
    .map((p) => startOf(p))
    .filter((s): s is Omit<LockedPage, 'label'> => !!s)
    .map((s, i) => ({ label: String(i + 1), ...s }));
}

export interface RevisedPage extends Page {
  label: string;
  /** Lines changed in the current revision set: print this page. */
  changed: boolean;
}

function pageSuffix(i: number): string {
  return i === 0 ? '' : SEQ[i - 1];
}

/**
 * Pages of a locked script after edits. Content keeps its locked page; what
 * overflows becomes A-pages, emptied pages merge into a range label.
 * `revised(id)` says whether an element changed in the current set.
 */
export function revisePages(
  elements: PagerElement[],
  locked: LockedPage[],
  layout: PageLayout = FINAL_DRAFT_LETTER,
  revised: (id: string) => boolean = () => false,
  removedNear: Set<string> = new Set(),
): RevisedPage[] {
  const index = new Map(elements.map((e, i) => [e.id, i]));
  // Locked page starts that still exist, in script order.
  const starts = locked
    .filter((l) => index.has(l.elementId))
    .map((l) => ({ ...l, at: index.get(l.elementId)! }))
    .sort((a, b) => a.at - b.at || a.offset - b.offset);
  const surviving = new Set(starts.map((s) => s.label));

  const out: RevisedPage[] = [];
  // Content before the first surviving start belongs to the first locked page.
  if (!starts.length || starts[0].at > 0 || starts[0].offset > 0) {
    starts.unshift({ label: locked[0]?.label ?? '1', elementId: elements[0]?.id ?? '', offset: 0, at: 0 });
  }
  const labelOrder = locked.map((l) => l.label);

  for (let i = 0; i < starts.length; i++) {
    const s = starts[i];
    const e = starts[i + 1];
    const slice: PagerElement[] = [];
    for (let k = s.at; k <= (e ? e.at : elements.length - 1); k++) {
      const el = elements[k];
      if (!el) break;
      const text = plainText(el.text);
      const from = k === s.at ? s.offset : 0;
      const to = e && k === e.at ? e.offset : text.length;
      if (e && k === e.at && e.offset === 0) break;
      const part = text.slice(from, to).trim();
      if (!part && (from > 0 || to < text.length)) continue;
      slice.push({ ...el, text: part });
    }
    const leadingCue = s.offset > 0 || s.cue ? s.cue : undefined;
    const paged = slice.length ? paginate(slice, layout, leadingCue ? { leadingCue } : {}).pages : [];
    // Locked pages whose start vanished are folded into this one: "34-35".
    const nextLabelIdx = e ? labelOrder.indexOf(e.label) : labelOrder.length;
    const gone = labelOrder.slice(labelOrder.indexOf(s.label) + 1, nextLabelIdx).filter((l) => !surviving.has(l));
    paged.forEach((p, j) => {
      let label = `${s.label}${pageSuffix(j)}`;
      if (j === paged.length - 1 && gone.length) label = `${label}-${gone[gone.length - 1]}`;
      const changed = j > 0 || p.lines.some((l) => l.elementId && (revised(l.elementId) || removedNear.has(l.elementId)));
      out.push({ ...p, index: out.length + 1, label, changed });
    });
  }
  return out;
}

/** Labels of the pages to print for a revision set, as one PDF. */
export function changedPageLabels(pages: RevisedPage[]): string[] {
  return pages.filter((p) => p.changed).map((p) => p.label);
}

// Revision marks -------------------------------------------------------------

export interface LockedElementState {
  type: string;
  text: string;
  sceneNumber?: string | null;
}

export interface RevisionDiff {
  /** Elements new or changed since the last issued set. */
  changed: string[];
  /** Scene headings whose scene was cut: they stay, marked OMITTED. */
  omittedScenes: string[];
  /** Elements next to a deletion: their pages print, with an asterisk. */
  removedNear: string[];
}

/**
 * Compare the script with its state when the last set was issued. Text is
 * compared without markup, so bold or a stray space don't colour a page.
 */
export function diffAgainstIssued(current: PagerElement[], issued: Map<string, LockedElementState>): RevisionDiff {
  const norm = (s: string) => plainText(s).replace(/\s+/g, ' ').trim();
  const changed: string[] = [];
  const omittedScenes: string[] = [];
  const removedNear: string[] = [];
  const present = new Set(current.map((e) => e.id));
  current.forEach((e) => {
    const was = issued.get(e.id);
    if (!was || was.type !== e.type || norm(was.text) !== norm(e.text)) changed.push(e.id);
    if (e.type === 'scene_heading' && e.omitted && was && !(was as { omitted?: boolean }).omitted) omittedScenes.push(e.id);
  });
  // A removed element marks the element after it (or before, at the end).
  const issuedOrder = Array.from(issued.keys());
  issuedOrder.forEach((id, i) => {
    if (present.has(id)) return;
    const after = issuedOrder.slice(i + 1).find((x) => present.has(x));
    const before = issuedOrder.slice(0, i).reverse().find((x) => present.has(x));
    const near = after ?? before;
    if (near && !removedNear.includes(near)) removedNear.push(near);
  });
  return { changed, omittedScenes, removedNear };
}

export type { Continuation };

/**
 * The 4.0 pager: the one source of truth for page breaks and eighths.
 * Written once, run on the server for locked pages, tested against scripts
 * exported from Final Draft (tests/pager/). Pure and deterministic.
 *
 * Rules, in Final Draft's order:
 * - Space before an element is dropped at the top of a page.
 * - Scene headings and shots keep at least `headingKeepLines` of what follows.
 * - Action splits only at a sentence end, with at least `minLinesBefore` lines
 *   left and `minLinesAfter` carried over. Otherwise it moves whole.
 * - A dialogue block (cue, parentheticals, lines) splits only inside dialogue,
 *   at a sentence end: "(MORE)" at the bottom, "NAME (CONT'D)" at the top.
 * - A character cue or parenthetical is never the last line of a page.
 * - A transition never starts a page: the paragraph before it comes along.
 */
import { FINAL_DRAFT_LETTER, bodyLines, widthChars, type PageLayout, type PagedType } from './layout';
import { wrap, plainText, sentenceEnds } from './wrap';

export interface PagerElement {
  id: string;
  type: string;
  text: string;
  sceneNumber?: string | null;
  omitted?: boolean;
}

export interface PageLine {
  elementId: string | null;
  type: PagedType | 'more' | 'contd' | 'blank' | 'continued';
  text: string;
  /** Characters from the left margin at 1.5in (scene numbers sit outside). */
  indent: number;
}

export interface Page {
  /** 1-based physical page. Locked labels like "34A" come from lock.ts. */
  index: number;
  lines: PageLine[];
  /** Elements that start on this page. */
  startIds: string[];
  /** Set when the page opens with the rest of an element split at the break. */
  continues?: Continuation;
}

/** Where a page starts inside a split element: offset into its plain text, and the repeated cue for dialogue. */
export interface Continuation {
  elementId: string;
  offset: number;
  cue?: string;
}

export interface PagerOptions {
  /** Start with a repeated "NAME (CONT'D)" cue: the first element continues a dialogue block. */
  leadingCue?: string;
}

export interface SceneLength {
  sceneId: string;
  sceneNumber: string | null;
  startPage: number;
  /** Length in eighths of a page, at least 1. */
  eighths: number;
}

export interface PagerResult {
  pages: Page[];
  /** Element id -> page where it starts. */
  pageOf: Record<string, number>;
  scenes: SceneLength[];
  linesPerPage: number;
}

const PAGED = new Set<string>(['scene_heading', 'action', 'character', 'parenthetical', 'dialogue', 'transition', 'shot', 'centered', 'lyrics', 'act']);
const HEADINGS = new Set(['scene_heading', 'shot']);

interface Para {
  el: PagerElement;
  type: PagedType;
  text: string;
  lines: string[];
  /** Where `text` starts in the element's plain text (non-zero for the rest of a split). */
  offset: number;
}

/** A unit the pager places: one paragraph, or a whole dialogue block. */
interface Block {
  kind: 'para' | 'dialogue';
  paras: Para[];
  spaceBefore: number;
  cont?: Continuation;
}

/** A way to cut a block: `head` lines stay, the rest becomes `tail`. */
interface Cut {
  head: PageLine[];
  tail: Block;
}

function formatText(el: PagerElement, type: PagedType, layout: PageLayout) {
  let t = plainText(el.text).replace(/\s+$/g, '');
  if (layout.elements[type].uppercase) t = t.toUpperCase();
  if (el.omitted && type === 'scene_heading') t = 'OMITTED';
  return t;
}

function makePara(el: PagerElement, type: PagedType, text: string, layout: PageLayout, offset = 0): Para {
  const spec = layout.elements[type];
  return { el, type, text, offset, lines: wrap(text, widthChars(layout, spec), widthChars(layout, spec, true)) };
}

/** Split a paragraph's text at `at`: the head, and the rest with its offset in the element. */
function splitPara(p: Para, at: number, layout: PageLayout): [Para, Para] {
  const restRaw = p.text.slice(at);
  const rest = restRaw.trimStart();
  return [
    makePara(p.el, p.type, p.text.slice(0, at), layout, p.offset),
    makePara(p.el, p.type, rest, layout, p.offset + at + (restRaw.length - rest.length)),
  ];
}

function linesOf(p: Para, layout: PageLayout): PageLine[] {
  const spec = layout.elements[p.type];
  const base = Math.round((spec.left - 1.5) * layout.charsPerInch);
  const w = widthChars(layout, spec);
  return p.lines.map((text, i) => {
    let indent = base + (i === 0 ? Math.round((spec.firstIndent ?? 0) * layout.charsPerInch) : 0);
    if (spec.align === 'right') indent = base + w - text.length;
    if (spec.align === 'center') indent = base + Math.floor((w - text.length) / 2);
    return { elementId: p.el.id, type: p.type, text, indent };
  });
}

function blockLines(b: Block, layout: PageLayout): PageLine[] {
  return b.paras.flatMap((p) => linesOf(p, layout));
}

function blockHeight(b: Block): number {
  return b.paras.reduce((s, p) => s + p.lines.length, 0);
}

function buildBlocks(elements: PagerElement[], layout: PageLayout, opts: PagerOptions): Block[] {
  const blocks: Block[] = [];
  if (opts.leadingCue) {
    const cue: PagerElement = { id: `${elements[0]?.id ?? 'cue'}:cue`, type: 'character', text: `${opts.leadingCue} ${layout.contd}` };
    blocks.push({ kind: 'dialogue', paras: [makePara(cue, 'character', formatText(cue, 'character', layout), layout)], spaceBefore: 0 });
  }
  let inOmitted = false;
  for (const el of elements) {
    if (!PAGED.has(el.type)) continue;
    const type = el.type as PagedType;
    if (type === 'scene_heading') inOmitted = !!el.omitted;
    else if (inOmitted || el.omitted) continue; // an omitted scene prints as its heading only
    const para = makePara(el, type, formatText(el, type, layout), layout);
    const last = blocks[blocks.length - 1];
    if ((type === 'dialogue' || type === 'parenthetical' || type === 'lyrics') && last?.kind === 'dialogue') {
      last.paras.push(para);
      continue;
    }
    blocks.push({
      kind: type === 'character' ? 'dialogue' : 'para',
      paras: [para],
      spaceBefore: layout.elements[type].spaceBefore,
    });
  }
  return blocks;
}

/** Every legal way to split a block, longest head first. */
function cuts(b: Block, layout: PageLayout): Cut[] {
  const out: Cut[] = [];
  if (b.kind === 'para') {
    const p = b.paras[0];
    if (p.type !== 'action') return out;
    const ends = layout.breakAtSentences ? sentenceEnds(p.text) : wordEnds(p.text);
    for (const at of ends.reverse()) {
      const [first, rest] = splitPara(p, at, layout);
      if (first.lines.length < layout.minLinesBefore || rest.lines.length < layout.minLinesAfter) continue;
      out.push({ head: linesOf(first, layout), tail: { kind: 'para', paras: [rest], spaceBefore: 0, cont: { elementId: p.el.id, offset: rest.offset } } });
    }
    return out;
  }
  // Dialogue: cut inside a dialogue paragraph, or between paragraphs after a dialogue one.
  const cue = b.paras[0];
  const cueName = cue.text.replace(/\s*\(CONT'D\)$/i, '');
  const contdCue = makePara(cue.el, 'character', `${cueName} ${layout.contd}`, layout);
  const moreLine = (): PageLine => ({
    elementId: null, type: 'more', text: layout.more,
    indent: Math.round((layout.elements.character.left - 1.5) * layout.charsPerInch),
  });
  for (let i = b.paras.length - 1; i >= 1; i--) {
    const p = b.paras[i];
    const before = b.paras.slice(0, i);
    const after = b.paras.slice(i + 1);
    const dlg = (xs: Para[]) => xs.filter((x) => x.type === 'dialogue').reduce((s, x) => s + x.lines.length, 0);
    const height = (xs: Para[]) => xs.reduce((s, x) => s + x.lines.length, 0);
    // Inside a dialogue paragraph, at a sentence end.
    if (p.type === 'dialogue') {
      const ends = layout.breakAtSentences ? sentenceEnds(p.text) : wordEnds(p.text);
      for (const at of ends.slice().reverse()) {
        const [first, rest] = splitPara(p, at, layout);
        if (dlg(before) + first.lines.length < layout.minLinesBefore || rest.lines.length + height(after) < layout.minLinesAfter) continue;
        out.push({
          head: [...before.flatMap((x) => linesOf(x, layout)), ...linesOf(first, layout), moreLine()],
          tail: { kind: 'dialogue', paras: [contdCue, rest, ...after], spaceBefore: 0, cont: { elementId: p.el.id, offset: rest.offset, cue: cueName } },
        });
      }
    }
    // Between paragraphs, right after a dialogue paragraph.
    if (before[before.length - 1].type === 'dialogue' && dlg(before) >= layout.minLinesBefore) {
      out.push({
        head: [...before.flatMap((x) => linesOf(x, layout)), moreLine()],
        tail: { kind: 'dialogue', paras: [contdCue, p, ...after], spaceBefore: 0, cont: { elementId: p.el.id, offset: p.offset, cue: cueName } },
      });
    }
  }
  return out;
}

function wordEnds(text: string): number[] {
  const out: number[] = [];
  const re = / +/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) out.push(m.index);
  return out;
}

/** Lines a block needs at minimum on the current page: its shortest legal head, or all of it. */
function minLead(b: Block, layout: PageLayout): number {
  const c = cuts(b, layout);
  return c.length ? c[c.length - 1].head.length : blockHeight(b);
}

export function paginate(elements: PagerElement[], layout: PageLayout = FINAL_DRAFT_LETTER, opts: PagerOptions = {}): PagerResult {
  const max = bodyLines(layout);
  const queue = buildBlocks(elements, layout, opts);
  let cont: Continuation | undefined;
  const pages: Page[] = [];
  let lines: PageLine[] = [];
  let placed: Array<{ block: Block; from: number }> = []; // blocks on the current page, for pulling back

  const pushPage = () => {
    pages.push({ index: pages.length + 1, lines, startIds: [], ...(cont ? { continues: cont } : {}) });
    lines = [];
    placed = [];
    cont = undefined;
  };
  const space = (b: Block) => (lines.length === 0 ? 0 : b.spaceBefore);
  const blank = (n: number): PageLine[] => Array.from({ length: n }, () => ({ elementId: null, type: 'blank' as const, text: '', indent: 0 }));

  for (let qi = 0; qi < queue.length; qi++) {
    const b = queue[qi];
    const first = b.paras[0];
    if (layout.elements[first.type].startsNewPage && lines.length) pushPage();

    if (lines.length === 0) cont = b.cont;
    const need = space(b) + blockHeight(b);
    const room = max - lines.length;
    const next = queue[qi + 1];

    // Scene headings and shots bring at least the start of what follows.
    const keep = HEADINGS.has(first.type) && next && !HEADINGS.has(next.paras[0].type)
      ? next.spaceBefore + Math.min(layout.headingKeepLines, minLead(next, layout), blockHeight(next))
      : 0;

    if (need + keep <= room) {
      placed.push({ block: b, from: lines.length });
      lines.push(...blank(space(b)), ...blockLines(b, layout));
      continue;
    }

    // Try to split this block across the break.
    if (!HEADINGS.has(first.type) && keep === 0) {
      const fit = cuts(b, layout).find((c) => space(b) + c.head.length <= room);
      if (fit) {
        lines.push(...blank(space(b)), ...fit.head);
        pushPage();
        queue.splice(qi + 1, 0, fit.tail);
        continue;
      }
    }

    if (lines.length === 0) {
      // Taller than a page and can't split: place it anyway and let it run over.
      placed.push({ block: b, from: 0 });
      lines.push(...blockLines(b, layout));
      continue;
    }

    // Move to the next page. A transition pulls the paragraph before it along.
    if (first.type === 'transition' && placed.length > 1) {
      const prev = placed[placed.length - 1];
      lines = lines.slice(0, prev.from);
      placed.pop();
      // A heading left dangling above the pulled paragraph comes too.
      const pulled: Block[] = [prev.block];
      while (placed.length > 1 && HEADINGS.has(placed[placed.length - 1].block.paras[0].type)) {
        const h = placed.pop()!;
        lines = lines.slice(0, h.from);
        pulled.unshift(h.block);
      }
      pushPage();
      queue.splice(qi, 0, ...pulled);
      qi--;
      continue;
    }
    // Headings never end a page.
    const pulled: Block[] = [];
    while (placed.length > 1 && HEADINGS.has(placed[placed.length - 1].block.paras[0].type)) {
      const h = placed.pop()!;
      lines = lines.slice(0, h.from);
      pulled.unshift(h.block);
    }
    pushPage();
    queue.splice(qi, 0, ...pulled);
    qi--;
  }
  if (lines.length || pages.length === 0) pushPage();

  // Index: where each element starts, and scene lengths in eighths.
  const pageOf: Record<string, number> = {};
  for (const p of pages)
    for (const l of p.lines)
      if (l.elementId && !l.elementId.endsWith(':cue') && !(l.elementId in pageOf)) { pageOf[l.elementId] = p.index; p.startIds.push(l.elementId); }

  const scenes: SceneLength[] = [];
  const sceneLines = new Map<string, Map<number, number>>();
  let current: string | null = null;
  const sceneOfEl = new Map<string, string>();
  for (const el of elements) {
    if (el.type === 'scene_heading') {
      current = el.id;
      scenes.push({ sceneId: el.id, sceneNumber: el.sceneNumber ?? null, startPage: 0, eighths: 0 });
      sceneLines.set(el.id, new Map());
    }
    if (current) sceneOfEl.set(el.id, current);
  }
  for (const p of pages) {
    let owner: string | null = null;
    for (const l of p.lines) {
      if (l.elementId) owner = sceneOfEl.get(l.elementId) ?? null;
      if (!owner) continue;
      const m = sceneLines.get(owner)!;
      m.set(p.index, (m.get(p.index) ?? 0) + 1);
    }
  }
  for (const s of scenes) {
    const m = sceneLines.get(s.sceneId)!;
    s.startPage = pageOf[s.sceneId] ?? 0;
    let total = 0;
    m.forEach((n) => { total += (n / max) * 8; });
    s.eighths = Math.max(1, Math.round(total));
  }

  return { pages, pageOf, scenes, linesPerPage: max };
}

/** "2 3/8" from eighths. */
export function formatEighths(e: number): string {
  const whole = Math.floor(e / 8);
  const rest = e % 8;
  if (!rest) return String(whole);
  return whole ? `${whole} ${rest}/8` : `${rest}/8`;
}

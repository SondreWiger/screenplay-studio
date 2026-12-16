/**
 * The editor's pages from the one pager (rule 3 of 4.0): the page breaks,
 * numbers and A-pages you see while writing are the ones the server prints,
 * the iPad shows and the schedule counts.
 *
 * The editor shows whole elements, so each element sits on the page where it
 * starts; a speech split with (MORE) shows on its first page. Elements the
 * pager doesn't print (notes, sections, synopses) stay with the element before.
 */
import { paginate, type PagerElement } from './paginate';
import { FINAL_DRAFT_A4, FINAL_DRAFT_LETTER, type PageLayout } from './layout';
import { revisePages, numberLockedScenes, type LockedPage } from './lock';

export interface EditorElement {
  id: string;
  element_type: string;
  content: string | null;
  scene_number?: string | null;
  is_omitted?: boolean | null;
}

export interface EditorPage<T> {
  pageNum: number;
  /** "12", or "34A" / "34-35" in a production-locked script. */
  label: string;
  elements: T[];
}

export interface EditorPages<T> {
  pages: EditorPage<T>[];
  /** Element id -> physical page (1-based). */
  elementPageMap: Record<string, number>;
  /** Element id -> printed page label. */
  elementPageLabel: Record<string, string>;
  /** Printed pages, including ones that only continue a split element. */
  pageCount: number;
}

export function layoutFor(size: 'letter' | 'a4'): PageLayout {
  return size === 'a4' ? FINAL_DRAFT_A4 : FINAL_DRAFT_LETTER;
}

export interface PageIndex {
  /** Element id -> index of the page it starts on. */
  start: Map<string, number>;
  labels: string[];
}

/** The expensive part: run the pager. Safe to compute from a slightly older copy of the script. */
export function pageIndex(
  elements: EditorElement[],
  size: 'letter' | 'a4',
  lock?: { pages: LockedPage[] | null; layout: PageLayout | null } | null,
): PageIndex {
  const input: PagerElement[] = elements.map((e) => ({
    id: e.id, type: e.element_type, text: e.content ?? '', sceneNumber: e.scene_number ?? null, omitted: !!e.is_omitted,
  }));
  const locked = lock?.pages?.length ? lock.pages : null;
  const layout = (locked && lock?.layout) || layoutFor(size);
  const paged = locked
    ? revisePages(numberLockedScenes(input), locked, layout).map((p) => ({ startIds: p.startIds, label: p.label }))
    : paginate(input, layout).pages.map((p) => ({ startIds: p.startIds, label: String(p.index) }));
  const start = new Map<string, number>();
  paged.forEach((p, i) => p.startIds.forEach((id) => { if (!start.has(id)) start.set(id, i); }));
  return { start, labels: paged.length ? paged.map((p) => p.label) : ['1'] };
}

/** The cheap part: put the current elements on those pages. New elements follow the one before. */
export function groupPages<T extends EditorElement>(elements: T[], index: PageIndex): EditorPages<T> {
  const pages: EditorPage<T>[] = index.labels.map((label, i) => ({ pageNum: i + 1, label, elements: [] }));
  const elementPageMap: Record<string, number> = {};
  const elementPageLabel: Record<string, string> = {};
  let at = 0;
  for (const el of elements) {
    const p = index.start.get(el.id);
    if (p !== undefined && p >= at) at = p; // never move back: keeps the editor's order
    pages[at].elements.push(el);
    elementPageMap[el.id] = at + 1;
    elementPageLabel[el.id] = pages[at].label;
  }
  // Pages that only continue a split element (no element starts there) show nothing in the editor.
  const shown = pages.filter((p, i) => p.elements.length || i === 0);
  return { pages: shown, elementPageMap, elementPageLabel, pageCount: index.labels.length };
}

export function editorPages<T extends EditorElement>(
  elements: T[],
  size: 'letter' | 'a4',
  lock?: { pages: LockedPage[] | null; layout: PageLayout | null } | null,
): EditorPages<T> {
  return groupPages(elements, pageIndex(elements, size, lock));
}

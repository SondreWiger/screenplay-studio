/**
 * Sides: the pages a shoot day needs, as the crew carries them. Every page
 * that holds a line of a scheduled scene is included, at its script page
 * number; lines of other scenes on those pages are struck through. Pure, so
 * the web, the apps and the PDF agree on which pages a day takes.
 */
import type { PageLine } from './paginate';

export interface SidesPage {
  label: string;
  lines: PageLine[];
  changed?: boolean;
}

/** The scene heading each element belongs to (none before the first heading). */
export function sceneOfElements(elements: Array<{ id: string; type: string }>): Map<string, string> {
  const out = new Map<string, string>();
  let scene: string | null = null;
  for (const e of elements) {
    if (e.type === 'scene_heading') scene = e.id;
    if (scene) out.set(e.id, scene);
  }
  return out;
}

/** Continued cues carry ids like "<id>:cue"; they belong to their element. */
const baseId = (id: string | null) => (id ? id.replace(/:cue$/, '') : null);

export interface Sides {
  pages: SidesPage[];
  /** Element ids to strike through: other scenes on the chosen pages. */
  struck: Set<string>;
  /** Wanted scenes that were not found in the script (omitted or deleted). */
  missing: string[];
}

export function selectSides(pages: SidesPage[], sceneOf: Map<string, string>, wanted: Set<string>): Sides {
  const chosen: SidesPage[] = [];
  const struck = new Set<string>();
  const found = new Set<string>();
  for (const p of pages) {
    const scenes = p.lines.map((l) => sceneOf.get(baseId(l.elementId) ?? '') ?? null);
    if (!scenes.some((s) => s !== null && wanted.has(s))) continue;
    chosen.push(p);
    p.lines.forEach((l, i) => {
      const id = baseId(l.elementId);
      if (!id || !l.text) return;
      const s = scenes[i];
      if (s !== null && wanted.has(s)) found.add(s);
      else struck.add(id);
    });
  }
  return { pages: chosen, struck, missing: Array.from(wanted).filter((s) => !found.has(s)) };
}

/**
 * Turn a request's scene list into heading ids. Accepts heading element ids
 * or scene numbers ("12", "12A"), as the schedule and the apps send either.
 */
export function resolveScenes(
  requested: string[],
  headings: Array<{ id: string; sceneNumber?: string | null }>,
): Set<string> {
  const byNumber = new Map<string, string>();
  const ids = new Set<string>();
  for (const h of headings) {
    ids.add(h.id);
    if (h.sceneNumber) byNumber.set(h.sceneNumber.toUpperCase(), h.id);
  }
  const out = new Set<string>();
  for (const r of requested) {
    const v = r.trim();
    if (!v) continue;
    if (ids.has(v)) out.add(v);
    else if (byNumber.has(v.toUpperCase())) out.add(byNumber.get(v.toUpperCase())!);
  }
  return out;
}

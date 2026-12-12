// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { writeFileSync } from 'fs';
import { paginate, type PagerElement } from '@/lib/pager/paginate';
import { sceneOfElements, selectSides, resolveScenes } from '@/lib/pager/sides';
import { printPages } from '@/lib/pager/pdf';
import { FINAL_DRAFT_LETTER } from '@/lib/pager/layout';

function script(scenes: number, lines: number): PagerElement[] {
  const els: PagerElement[] = [{ id: 'title', type: 'action', text: 'FADE IN:' }];
  for (let s = 1; s <= scenes; s++) {
    els.push({ id: `h${s}`, type: 'scene_heading', text: `INT. CAFE ${s} - DAY`, sceneNumber: String(s) });
    for (let k = 0; k < lines; k++) els.push({ id: `a${s}-${k}`, type: 'action', text: `Scene ${s} beat ${k}. Mai stares at the rain on the window for a long time.` });
    els.push({ id: `c${s}`, type: 'character', text: 'MAI' }, { id: `d${s}`, type: 'dialogue', text: 'I never liked masks. Not even the cheap ones, the ones that smell of glue and somebody else.' });
  }
  return els;
}

const pagesOf = (els: PagerElement[]) => paginate(els, FINAL_DRAFT_LETTER).pages.map((p) => ({ label: String(p.index), lines: p.lines }));

describe('sides', () => {
  it('maps elements to their scene', () => {
    const m = sceneOfElements(script(2, 1).map((e) => ({ id: e.id, type: e.type })));
    expect(m.get('title')).toBeUndefined();
    expect(m.get('a1-0')).toBe('h1');
    expect(m.get('d2')).toBe('h2');
  });

  it('takes every page a scene touches and strikes the other scenes on them', () => {
    const els = script(10, 5);
    const pages = pagesOf(els);
    const sceneOf = sceneOfElements(els);
    const s = selectSides(pages, sceneOf, new Set(['h4']));
    // Every chosen page holds scene 4; no other page does.
    const holds = (p: typeof pages[number]) => p.lines.some((l) => l.elementId && sceneOf.get(l.elementId.replace(/:cue$/, '')) === 'h4');
    expect(s.pages.length).toBeGreaterThan(0);
    expect(s.pages.every(holds)).toBe(true);
    expect(pages.filter(holds).map((p) => p.label)).toEqual(s.pages.map((p) => p.label));
    // Neighbouring scenes on those pages are struck; scene 4 never is.
    expect(Array.from(s.struck).some((id) => sceneOf.get(id) === 'h4')).toBe(false);
    expect(s.struck.size).toBeGreaterThan(0);
    expect(s.missing).toEqual([]);
  });

  it('reports scenes with no pages', () => {
    const els = script(3, 1);
    const s = selectSides(pagesOf(els), sceneOfElements(els), new Set(['h2', 'gone']));
    expect(s.missing).toEqual(['gone']);
  });

  it('accepts heading ids or scene numbers', () => {
    const heads = [{ id: 'h1', sceneNumber: '1' }, { id: 'h2', sceneNumber: '12A' }, { id: 'h3', sceneNumber: null }];
    expect(Array.from(resolveScenes(['12a', 'h3', ' ', 'nope'], heads))).toEqual(['h2', 'h3']);
  });

  it('prints with a banner and struck lines', () => {
    const els = script(6, 4);
    const s = selectSides(pagesOf(els), sceneOfElements(els), new Set(['h2', 'h3']));
    const pdf = printPages(s.pages, {
      layout: FINAL_DRAFT_LETTER, struck: s.struck, banner: 'SIDES - DAY 3 - TUE 9 FEB',
      sceneNumbers: Object.fromEntries(els.filter((e) => e.sceneNumber).map((e) => [e.id, e.sceneNumber])),
    });
    const text = Buffer.from(pdf).toString('latin1');
    expect(text.startsWith('%PDF')).toBe(true);
    expect(text).toContain('SIDES - DAY 3');
    expect(text).toContain(`/Count ${s.pages.length}`);
    if (process.env.SIDES_PDF_OUT) writeFileSync(process.env.SIDES_PDF_OUT, pdf);
  });
});

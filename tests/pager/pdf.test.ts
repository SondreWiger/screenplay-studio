// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { writeFileSync } from 'fs';
import { printPages } from '@/lib/pager/pdf';
import { lockPages, revisePages } from '@/lib/pager/lock';
import { FINAL_DRAFT_LETTER } from '@/lib/pager/layout';
import type { PagerElement } from '@/lib/pager/paginate';

describe('changed pages PDF', () => {
  it('prints only the changed pages, with header, scene numbers and asterisks', () => {
    const els: PagerElement[] = [];
    for (let s = 1; s <= 8; s++) {
      els.push({ id: `h${s}`, type: 'scene_heading', text: `INT. CAFE ${s} - DAY`, sceneNumber: String(s) });
      for (let k = 0; k < 6; k++) els.push({ id: `a${s}-${k}`, type: 'action', text: 'Mai stares at the rain on the window for a long time. She does not look away.' });
      els.push({ id: `c${s}`, type: 'character', text: 'MAI' }, { id: `d${s}`, type: 'dialogue', text: 'I never liked masks.' });
    }
    const locked = lockPages(els);
    const edited = els.map((e) => (e.id === 'd3' ? { ...e, text: 'I always liked masks. Even the cheap ones.' } : e));
    const pages = revisePages(edited, locked, FINAL_DRAFT_LETTER, (id) => id === 'd3');
    const changed = pages.filter((p) => p.changed);
    expect(changed.length).toBe(1);
    const pdf = printPages(changed, {
      layout: FINAL_DRAFT_LETTER, revised: new Set(['d3']), revisionHeader: 'BLUE REVISION - 12/12/26',
      sceneNumbers: Object.fromEntries(els.filter((e) => e.sceneNumber).map((e) => [e.id, e.sceneNumber])),
    });
    const text = Buffer.from(pdf).toString('latin1');
    expect(text.startsWith('%PDF')).toBe(true);
    expect(text).toContain('BLUE REVISION');
    expect(text).toContain('/Count 1');
    if (process.env.PAGER_PDF_OUT) writeFileSync(process.env.PAGER_PDF_OUT, pdf);
  });
});

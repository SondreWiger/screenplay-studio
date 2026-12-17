import { describe, it, expect } from 'vitest';
import { editorPages } from '@/lib/pager/editor';
import { paginate, FINAL_DRAFT_LETTER } from '@/lib/pager';
import { lockPages, numberScenes } from '@/lib/pager/lock';

const el = (id: string, element_type: string, content: string) => ({ id, element_type, content, scene_number: null, is_omitted: false });
function script(scenes: number) {
  const out = [];
  for (let s = 1; s <= scenes; s++) {
    out.push(el(`h${s}`, 'scene_heading', `INT. ROOM ${s} - DAY`));
    out.push(el(`a${s}`, 'action', 'She waits by the window. The rain does not stop. Nobody comes. '.repeat(3)));
    out.push(el(`c${s}`, 'character', 'ANNA'));
    out.push(el(`d${s}`, 'dialogue', 'I told you I would wait, and I did. I waited all night.'));
    out.push(el(`n${s}`, 'note', 'a private note'));
  }
  return out;
}

describe('editor pages from the one pager', () => {
  it('match the server pager page for page', () => {
    const els = script(40);
    const ed = editorPages(els, 'letter');
    const server = paginate(els.map((e) => ({ id: e.id, type: e.element_type, text: e.content })), FINAL_DRAFT_LETTER);
    for (const e of els) if (server.pageOf[e.id]) expect(ed.elementPageMap[e.id]).toBe(server.pageOf[e.id]);
    expect(ed.pages.length).toBe(server.pages.length);
  });

  it('keeps every element once, in order, notes with the element before', () => {
    const els = script(25);
    const ed = editorPages(els, 'a4');
    expect(ed.pages.flatMap((p) => p.elements.map((e) => e.id))).toEqual(els.map((e) => e.id));
    for (let s = 1; s <= 25; s++) expect(ed.elementPageMap[`n${s}`]).toBe(ed.elementPageMap[`d${s}`]);
  });

  it('a locked script shows A-pages where new text overflows', () => {
    const els = script(10);
    const locked = lockPages(numberScenes(els.map((e) => ({ id: e.id, type: e.element_type, text: e.content }))), FINAL_DRAFT_LETTER);
    const grown = [...els.slice(0, 3), el('x', 'action', 'More rain. '.repeat(400)), ...els.slice(3)];
    const ed = editorPages(grown, 'letter', { pages: locked, layout: FINAL_DRAFT_LETTER });
    expect(ed.pages.some((p) => /^\d+A$/.test(p.label))).toBe(true);
    expect(ed.elementPageLabel['h1']).toBe('1');
  });

  it('an empty script is one page', () => {
    expect(editorPages([], 'letter').pages).toEqual([{ pageNum: 1, label: '1', elements: [] }]);
  });
});

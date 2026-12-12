// @vitest-environment node
import { describe, it, expect } from 'vitest';
import {
  revisionSet, compareSceneNumbers, insertSceneNumber, numberLockedScenes,
  lockPages, revisePages, changedPageLabels, diffAgainstIssued,
} from '@/lib/pager/lock';
import { paginate, type PagerElement } from '@/lib/pager/paginate';

const sentence = 'Mai stares at the rain on the window for a long time.';
let n = 0;
const el = (type: string, text: string, extra: Partial<PagerElement> = {}): PagerElement => ({ id: `e${++n}`, type, text, ...extra });

/** A script of `scenes` scenes, each a heading and `paras` action lines. */
function script(scenes: number, paras = 6) {
  const out: PagerElement[] = [];
  for (let s = 1; s <= scenes; s++) {
    out.push(el('scene_heading', `INT. ROOM ${s} - DAY`, { sceneNumber: String(s) }));
    for (let p = 0; p < paras; p++) out.push(el('action', `${sentence} ${sentence}`));
  }
  return out;
}

describe('revision colours', () => {
  it('follows the standard sequence, then Double White', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => revisionSet(i).color)).toEqual(['white', 'blue', 'pink', 'yellow', 'green', 'goldenrod', 'buff', 'salmon', 'cherry']);
    expect(revisionSet(1).label).toBe('Blue');
    expect(revisionSet(9)).toMatchObject({ color: 'white', pass: 2, label: 'Double White' });
    expect(revisionSet(10).label).toBe('Double Blue');
  });
});

describe('scene numbers', () => {
  it('orders A-scenes the production way', () => {
    const order = ['12', 'A12A', '12A', '12B', '12Z', '12AA', 'A13', 'B13', '13'];
    const shuffled = [...order].reverse();
    expect(shuffled.sort(compareSceneNumbers)).toEqual(order);
  });

  it('numbers an inserted scene between its neighbours', () => {
    expect(insertSceneNumber('12', '13')).toBe('12A');
    expect(insertSceneNumber('12', '13', ['12A'])).toBe('12B');
    expect(insertSceneNumber('12A', '13')).toBe('12B');
    expect(insertSceneNumber('12', '12A')).toBe('A12A');
    expect(insertSceneNumber(null, '1')).toBe('A1');
    expect(insertSceneNumber('40', null)).toBe('40A');
    expect(insertSceneNumber('12H', '13')).toBe('12J'); // no I or O
  });

  it('keeps locked numbers and fills in new scenes', () => {
    const els = [
      { type: 'scene_heading', sceneNumber: '1' },
      { type: 'scene_heading', sceneNumber: null },
      { type: 'scene_heading', sceneNumber: null },
      { type: 'scene_heading', sceneNumber: '2' },
    ];
    expect(numberLockedScenes(els).map((e) => e.sceneNumber)).toEqual(['1', '1A', '1B', '2']);
  });
});

describe('locked pages', () => {
  it('an unchanged script keeps its pages exactly', () => {
    const els = script(12);
    const locked = lockPages(els);
    const pages = revisePages(els, locked);
    expect(pages.map((p) => p.label)).toEqual(locked.map((l) => l.label));
    expect(pages.length).toBe(paginate(els).pages.length);
    expect(changedPageLabels(pages)).toEqual([]);
  });

  it('keeps a paragraph split across a locked break where it was', () => {
    const els = script(1, 3);
    els.push(el('action', Array.from({ length: 70 }, () => sentence).join(' ')));
    const locked = lockPages(els);
    expect(locked.some((l) => l.offset > 0)).toBe(true);
    expect(revisePages(els, locked).map((p) => p.label)).toEqual(locked.map((l) => l.label));
  });

  it('overflow becomes A-pages, and only changed pages print', () => {
    const els = script(12);
    const locked = lockPages(els);
    const target = els.find((e, i) => i > 0 && e.type === 'action')!; // on page 1
    const added = Array.from({ length: 10 }, () => el('action', `${sentence} New.`));
    const at = els.indexOf(target) + 1;
    const edited = [...els.slice(0, at), ...added, ...els.slice(at)];
    const addedIds = new Set(added.map((a) => a.id));
    const pages = revisePages(edited, locked, undefined, (id) => addedIds.has(id));
    const labels = pages.map((p) => p.label);
    expect(labels.slice(0, 3)).toEqual(['1', '1A', '2']);
    expect(labels.filter((l) => !l.endsWith('A'))).toEqual(locked.map((l) => l.label));
    expect(changedPageLabels(pages)).toEqual(['1', '1A']);
  });

  it('emptied pages merge into a range label', () => {
    const els = script(12);
    const locked = lockPages(els);
    const p3 = locked.find((l) => l.label === '3')!;
    const p4 = locked.find((l) => l.label === '4')!;
    const i3 = els.findIndex((e) => e.id === p3.elementId);
    const i4 = els.findIndex((e) => e.id === p4.elementId);
    // Cut everything that was on page 3
    const edited = els.filter((_, i) => i < i3 || i >= i4);
    const pages = revisePages(edited, locked);
    expect(pages.map((p) => p.label)).toContain('2-3');
    expect(pages.length).toBe(locked.length - 1);
  });
});

describe('revision marks', () => {
  it('finds changed, new and removed elements, ignoring markup', () => {
    const issued = new Map([
      ['a', { type: 'action', text: 'One.' }],
      ['b', { type: 'action', text: 'Two.' }],
      ['c', { type: 'action', text: 'Three.' }],
      ['d', { type: 'action', text: 'Four.' }],
    ]);
    const current: PagerElement[] = [
      { id: 'a', type: 'action', text: '<b>One.</b> ' },
      { id: 'b', type: 'action', text: 'Two, changed.' },
      { id: 'x', type: 'action', text: 'New.' },
      { id: 'd', type: 'action', text: 'Four.' },
    ];
    expect(diffAgainstIssued(current, issued)).toEqual({ changed: ['b', 'x'], omittedScenes: [], removedNear: ['d'] });
  });
});

// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, existsSync } from 'fs';
import path from 'path';
import { paginate, formatEighths, type PagerElement } from '@/lib/pager/paginate';
import { FINAL_DRAFT_LETTER, bodyLines } from '@/lib/pager/layout';
import { wrap, sentenceEnds } from '@/lib/pager/wrap';
import { parseFdxDocument } from '@/lib/pager/fdx';

let n = 0;
const el = (type: string, text: string, extra: Partial<PagerElement> = {}): PagerElement => ({ id: `e${++n}`, type, text, ...extra });
const sentence = 'Mai stares at the rain on the window for a long time.';
const para = (sentences: number) => Array.from({ length: sentences }, () => sentence).join(' ');
const lineTexts = (r: ReturnType<typeof paginate>, page: number) => r.pages[page - 1].lines.filter((l) => l.type !== 'blank').map((l) => l.text);

describe('wrap', () => {
  it('wraps at spaces to the width', () => {
    expect(wrap('aaa bbb ccc', 7)).toEqual(['aaa bbb', 'ccc']);
    expect(wrap('aaa bbb ccc', 3)).toEqual(['aaa', 'bbb', 'ccc']);
  });
  it('breaks after a hyphen and cuts words longer than a line', () => {
    expect(wrap('well-known', 6)).toEqual(['well-', 'known']);
    expect(wrap('abcdefghij', 4)).toEqual(['abcd', 'efgh', 'ij']);
  });
  it('keeps hard line breaks and the first-line width', () => {
    expect(wrap('a\nb', 10)).toEqual(['a', 'b']);
    expect(wrap('aa bb cc', 5, 2)).toEqual(['aa', 'bb cc']);
  });
  it('finds sentence ends', () => {
    expect(sentenceEnds('One. Two? "Three!" Four')).toEqual([4, 9, 18]);
  });
});

describe('paginate', () => {
  const max = bodyLines(FINAL_DRAFT_LETTER);

  it('has 54 body lines on a Final Draft letter page', () => {
    expect(max).toBe(54);
  });

  it('wraps action at 60 and dialogue at 35 characters', () => {
    const r = paginate([el('action', 'x '.repeat(40).trim()), el('character', 'MAI'), el('dialogue', 'y '.repeat(20).trim())]);
    const lines = r.pages[0].lines.filter((l) => l.type !== 'blank');
    expect(lines.filter((l) => l.type === 'action').map((l) => l.text.length)).toEqual([59, 19]);
    expect(lines.filter((l) => l.type === 'dialogue').map((l) => l.text.length)).toEqual([35, 3]);
    expect(lines.find((l) => l.type === 'character')!.indent).toBe(20);
  });

  it('drops space before at the top of a page', () => {
    const r = paginate([el('scene_heading', 'INT. CAFE - DAY'), el('action', 'x')]);
    expect(r.pages[0].lines[0].type).toBe('scene_heading');
  });

  it('never ends a page on a scene heading', () => {
    const filler = Array.from({ length: 26 }, () => el('action', 'x')); // 1 + 25*2 = 51 lines
    const h = el('scene_heading', 'INT. CAFE - NIGHT');
    const r = paginate([...filler, h, el('action', 'After.')]);
    expect(r.pageOf[h.id]).toBe(2);
    expect(lineTexts(r, 1).slice(-1)[0]).toBe('x');
  });

  it('splits long action at a sentence end with two lines either side', () => {
    const filler = Array.from({ length: 24 }, () => el('action', 'x')); // 47 lines
    const long = el('action', para(8)); // 8 sentences ~ 8 lines
    const r = paginate([...filler, long]);
    expect(r.pages.length).toBe(2);
    const bottom = r.pages[0].lines.filter((l) => l.elementId === long.id);
    const top = r.pages[1].lines.filter((l) => l.elementId === long.id);
    expect(bottom.length).toBeGreaterThanOrEqual(2);
    expect(top.length).toBeGreaterThanOrEqual(2);
    expect(bottom[bottom.length - 1].text.endsWith('.')).toBe(true);
    expect(r.pageOf[long.id]).toBe(1);
  });

  it('moves action without a sentence end whole', () => {
    const filler = Array.from({ length: 25 }, () => el('action', 'x')); // 49 lines
    const long = el('action', 'word '.repeat(80).trim()); // 7 lines, no sentence end
    const r = paginate([...filler, long]);
    expect(r.pageOf[long.id]).toBe(2);
  });

  it("splits dialogue with (MORE) and NAME (CONT'D)", () => {
    const filler = Array.from({ length: 24 }, () => el('action', 'x')); // 47 lines
    const cue = el('character', 'Mai');
    const d = el('dialogue', para(4)); // ~ 8 lines at 35 chars
    const r = paginate([...filler, cue, d]);
    const p1 = lineTexts(r, 1);
    const p2 = lineTexts(r, 2);
    expect(p1[p1.length - 1]).toBe('(MORE)');
    expect(p2[0]).toBe("MAI (CONT'D)");
  });

  it('never leaves a cue or parenthetical at the bottom', () => {
    const filler = Array.from({ length: 26 }, () => el('action', 'x')); // 51 lines
    const cue = el('character', 'ROBERT');
    const par = el('parenthetical', '(quiet)');
    const r = paginate([...filler, cue, par, el('dialogue', 'No.')]);
    expect(r.pageOf[cue.id]).toBe(2);
    expect(r.pageOf[par.id]).toBe(2);
  });

  it('never starts a page with a transition', () => {
    const filler = Array.from({ length: 26 }, () => el('action', 'x')); // 51 lines
    const last = el('action', 'She leaves.');
    const t = el('transition', 'CUT TO:');
    const r = paginate([...filler, last, t]);
    expect(r.pageOf[t.id]).toBe(2);
    expect(r.pageOf[last.id]).toBe(2);
  });

  it('prints an omitted scene as its heading only', () => {
    const r = paginate([el('scene_heading', 'INT. CAFE', { omitted: true, sceneNumber: '12' }), el('action', 'gone'), el('scene_heading', 'EXT. STREET')]);
    expect(lineTexts(r, 1)).toEqual(['OMITTED', 'EXT. STREET']);
  });

  it('measures scenes in eighths', () => {
    const h1 = el('scene_heading', 'INT. A');
    const h2 = el('scene_heading', 'INT. B');
    const r = paginate([h1, ...Array.from({ length: 13 }, () => el('action', 'x')), h2, el('action', 'y')]);
    const [a, b] = r.scenes;
    expect(a.eighths).toBe(4); // 27 lines of 54
    expect(b.eighths).toBe(1);
    expect(formatEighths(20)).toBe('2 4/8');
    expect(formatEighths(3)).toBe('3/8');
  });
});

describe('FDX', () => {
  const fdx = `<?xml version="1.0" encoding="UTF-8"?>
<FinalDraft DocumentType="Script" Version="5">
<Content>
<Paragraph Number="1" Type="Scene Heading"><SceneProperties Length="1/8" Page="1"/><Text>INT. CAFE - DAY</Text></Paragraph>
<Paragraph Type="Action"><Text>Mai &amp; Robert sit. </Text><Text Style="Bold">Rain.</Text></Paragraph>
<Paragraph Type="Character"><Text>MAI</Text></Paragraph>
<Paragraph Type="Dialogue"><Text>Hi.</Text></Paragraph>
</Content>
<ElementSettings Type="Dialogue"><FontSpec Font="Courier Final Draft" Size="12" Style=""/><ParagraphSpec Alignment="Left" FirstIndent="0.00" LeftIndent="2.50" RightIndent="5.90" SpaceBefore="0"/></ElementSettings>
<PageLayout BottomMargin="72" TopMargin="72" BreakDialogueAndActionAtSentences="Yes"><PageSize Height="11.00" Width="8.50"/></PageLayout>
</FinalDraft>`;
  it('reads paragraphs and settings', () => {
    const d = parseFdxDocument(fdx);
    expect(d.paragraphs.map((p) => [p.type, p.text])).toEqual([
      ['scene_heading', 'INT. CAFE - DAY'], ['action', 'Mai & Robert sit. Rain.'], ['character', 'MAI'], ['dialogue', 'Hi.'],
    ]);
    expect(d.paragraphs[0].sceneNumber).toBe('1');
    expect(d.layout.elements.dialogue.right).toBe(5.9);
    expect(paginate(d.paragraphs, d.layout).pages.length).toBe(1);
  });
});

// The Final Draft test set. Each fixture is a real script exported as FDX and PDF.
describe('Final Draft parity', () => {
  const dir = path.resolve(__dirname, 'fixtures');
  const names = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.fdx')).map((f) => f.slice(0, -4)) : [];
  const norm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20);
  const report: Array<{ name: string; ours: number; theirs: number; breaksMatched: number }> = [];

  for (const name of names) {
    it(`${name} matches Final Draft's page count`, () => {
      const exp = JSON.parse(readFileSync(path.join(dir, `${name}.expected.json`), 'utf8')) as { pages: number; starts: string[] };
      const doc = parseFdxDocument(readFileSync(path.join(dir, `${name}.fdx`), 'utf8'));
      const r = paginate(doc.paragraphs, doc.layout);
      const starts = r.pages.map((p) => p.lines.find((l) => l.type !== 'blank')?.text ?? '');
      const matched = exp.starts.filter((s, i) => starts[i] !== undefined && norm(starts[i]) === norm(s)).length;
      report.push({ name, ours: r.pages.length, theirs: exp.pages, breaksMatched: matched });
      expect(r.pages.length).toBe(exp.pages);
    });
  }

  it('reports the test set', () => {
    if (!names.length) {
      console.info('[pager] No Final Draft fixtures yet. See tests/pager/fixtures/README.md.');
      return;
    }
    const exact = report.filter((r) => r.ours === r.theirs).length;
    console.info(`[pager] ${exact}/${report.length} scripts page-count exact`, report);
  });
});

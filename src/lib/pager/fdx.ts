/**
 * Reads a Final Draft .fdx file without a DOM, so it runs on the server and in
 * tests: the paragraphs, and the page and element settings the file was
 * written with, so our pages can be compared with Final Draft's own.
 */
import { FINAL_DRAFT_LETTER, type PageLayout, type PagedType } from './layout';
import type { PagerElement } from './paginate';

const TYPE_MAP: Record<string, string> = {
  'Scene Heading': 'scene_heading', Action: 'action', Character: 'character', Dialogue: 'dialogue',
  Parenthetical: 'parenthetical', Transition: 'transition', Shot: 'shot', General: 'action',
  'Cast List': 'action', Centered: 'centered', Lyrics: 'lyrics', 'New Act': 'act', 'End of Act': 'centered',
};

function attrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([\w:-]+)="([^"]*)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(tag))) out[m[1]] = m[2];
  return out;
}

function decode(s: string): string {
  return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&');
}

export interface FdxParagraph extends PagerElement {
  /** Final Draft's paragraph type, as written. */
  fdxType: string;
  /** Revision id from <Paragraph RevisionID>, or a revised text run. */
  revised: boolean;
}

export interface FdxDocument {
  paragraphs: FdxParagraph[];
  layout: PageLayout;
}

export function parseFdxDocument(xml: string): FdxDocument {
  const layout: PageLayout = JSON.parse(JSON.stringify(FINAL_DRAFT_LETTER));
  layout.name = 'From FDX';

  const size = xml.match(/<PageSize\b[^>]*>/);
  if (size) {
    const a = attrs(size[0]);
    if (a.Height) layout.height = Number(a.Height);
  }
  const pl = xml.match(/<PageLayout\b[^>]*>/);
  if (pl) {
    const a = attrs(pl[0]);
    if (a.TopMargin) layout.top = Number(a.TopMargin) / 72;
    if (a.BottomMargin) layout.bottom = Number(a.BottomMargin) / 72;
    if (a.BreakDialogueAndActionAtSentences) layout.breakAtSentences = a.BreakDialogueAndActionAtSentences === 'Yes';
    if (a.DocumentLeading === 'Tight') layout.linesPerInch = 6.5;
  }
  const settings = xml.match(/<ElementSettings\b[^>]*Type="[^"]+"[^>]*>[\s\S]*?<\/ElementSettings>/g) ?? [];
  for (const block of settings) {
    const type = TYPE_MAP[attrs(block.match(/<ElementSettings\b[^>]*>/)![0]).Type];
    if (!type || !(type in layout.elements)) continue;
    const ps = block.match(/<ParagraphSpec\b[^>]*>/);
    const fs = block.match(/<FontSpec\b[^>]*>/);
    const spec = layout.elements[type as PagedType];
    if (ps) {
      const a = attrs(ps[0]);
      if (a.LeftIndent) spec.left = Number(a.LeftIndent);
      if (a.RightIndent) spec.right = Number(a.RightIndent);
      if (a.FirstIndent) spec.firstIndent = Number(a.FirstIndent);
      if (a.SpaceBefore) spec.spaceBefore = Number(a.SpaceBefore) / 12;
      if (a.Alignment) spec.align = a.Alignment === 'Right' ? 'right' : a.Alignment === 'Center' ? 'center' : 'left';
      if (a.StartsNewPage) spec.startsNewPage = a.StartsNewPage === 'Yes';
    }
    if (fs) spec.uppercase = /AllCaps/.test(attrs(fs[0]).Style ?? '');
  }

  // Paragraphs of the script body only (not the title page or headers).
  const content = xml.match(/<Content>([\s\S]*?)<\/Content>/)?.[1] ?? '';
  const paragraphs: FdxParagraph[] = [];
  const re = /<Paragraph\b([^>]*)>([\s\S]*?)<\/Paragraph>/g;
  let m: RegExpExecArray | null;
  let n = 0;
  while ((m = re.exec(content))) {
    const a = attrs(m[1]);
    const body = m[2].replace(/<SceneProperties[\s\S]*?<\/SceneProperties>/g, '').replace(/<DualDialogue>|<\/DualDialogue>/g, '');
    const runs = body.match(/<Text\b[^>]*>[\s\S]*?<\/Text>|<Text\b[^>]*\/>/g) ?? [];
    const text = runs.map((r) => decode(r.replace(/<Text\b[^>]*\/>|<Text\b[^>]*>|<\/Text>/g, ''))).join('');
    const fdxType = a.Type ?? 'General';
    paragraphs.push({
      id: `p${++n}`,
      type: TYPE_MAP[fdxType] ?? 'action',
      text,
      fdxType,
      sceneNumber: a.Number ?? null,
      omitted: /OMITTED/i.test(text) && fdxType === 'Scene Heading' && !!a.Number,
      revised: !!a.RevisionID || runs.some((r) => /RevisionID="[1-9]/.test(r)),
    });
  }
  return { paragraphs, layout };
}

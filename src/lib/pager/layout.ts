/**
 * Page geometry for the 4.0 pager. Defaults are Final Draft's screenplay
 * template: US Letter, Courier 12 (10 characters per inch, 6 lines per inch),
 * 1in top and bottom. An FDX file carries its own settings; fdx.ts reads them
 * so a production's pages match the file it came from.
 */

export type PagedType =
  | 'scene_heading' | 'action' | 'character' | 'parenthetical' | 'dialogue'
  | 'transition' | 'shot' | 'centered' | 'lyrics' | 'act';

export interface ElementSpec {
  /** Left and right edges, inches from the page's left edge. */
  left: number;
  right: number;
  /** Extra indent of the first line (Final Draft hangs a parenthetical's "("). */
  firstIndent?: number;
  /** Blank space before, in lines. Dropped at the top of a page. */
  spaceBefore: number;
  align?: 'left' | 'center' | 'right';
  uppercase?: boolean;
  startsNewPage?: boolean;
}

export interface PageLayout {
  name: string;
  /** Page height and margins in inches. */
  height: number;
  top: number;
  bottom: number;
  linesPerInch: number;
  charsPerInch: number;
  elements: Record<PagedType, ElementSpec>;
  /** Split action and dialogue only at sentence ends. */
  breakAtSentences: boolean;
  /** Minimum lines of a split paragraph left at the bottom / carried to the top. */
  minLinesBefore: number;
  minLinesAfter: number;
  /** Lines of the next paragraph a scene heading must keep with it. */
  headingKeepLines: number;
  /** (MORE) / (CONT'D) labels. */
  more: string;
  contd: string;
  /** "CONTINUED:" at page tops and "(CONTINUED)" at bottoms when a scene runs over. Off in FD by default. */
  sceneContinueds: boolean;
}

export const FINAL_DRAFT_LETTER: PageLayout = {
  name: 'Final Draft (US Letter)',
  height: 11,
  top: 1,
  bottom: 1,
  linesPerInch: 6,
  charsPerInch: 10,
  elements: {
    scene_heading: { left: 1.5, right: 7.5, spaceBefore: 2, uppercase: true },
    action: { left: 1.5, right: 7.5, spaceBefore: 1 },
    character: { left: 3.5, right: 7.25, spaceBefore: 1, uppercase: true },
    parenthetical: { left: 3.0, right: 5.5, firstIndent: -0.1, spaceBefore: 0 },
    dialogue: { left: 2.5, right: 6.0, spaceBefore: 0 },
    transition: { left: 5.5, right: 7.1, spaceBefore: 1, align: 'right', uppercase: true },
    shot: { left: 1.5, right: 7.5, spaceBefore: 2, uppercase: true },
    centered: { left: 1.5, right: 7.5, spaceBefore: 1, align: 'center' },
    lyrics: { left: 2.5, right: 6.0, spaceBefore: 0 },
    act: { left: 1.5, right: 7.5, spaceBefore: 0, align: 'center', uppercase: true, startsNewPage: true },
  },
  breakAtSentences: true,
  minLinesBefore: 2,
  minLinesAfter: 2,
  headingKeepLines: 2,
  more: '(MORE)',
  contd: "(CONT'D)",
  sceneContinueds: false,
};

/** A4 with the same element positions, as Final Draft's A4 template does. */
export const FINAL_DRAFT_A4: PageLayout = { ...FINAL_DRAFT_LETTER, name: 'Final Draft (A4)', height: 11.69 };

export function bodyLines(l: PageLayout): number {
  return Math.round((l.height - l.top - l.bottom) * l.linesPerInch);
}

export function widthChars(l: PageLayout, s: ElementSpec, first = false): number {
  return Math.max(1, Math.round((s.right - s.left - (first ? s.firstIndent ?? 0 : 0)) * l.charsPerInch));
}

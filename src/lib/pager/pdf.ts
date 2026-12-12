/**
 * Prints pages from the one pager as a PDF: the whole script, or only the
 * changed pages of a revision set (the thing a 1st AD hands out). Courier 12,
 * scene numbers in both margins, asterisks in the right margin on revised
 * lines, and a revision header on every changed page.
 */
import { jsPDF } from 'jspdf';
import type { PageLine } from './paginate';
import type { PageLayout } from './layout';

export interface PrintPage {
  label: string;
  lines: PageLine[];
  changed?: boolean;
}

export interface PrintOptions {
  layout: PageLayout;
  /** Element ids whose lines get an asterisk. */
  revised?: Set<string>;
  /** Scene number per scene heading element id. */
  sceneNumbers?: Record<string, string | null | undefined>;
  /** "BLUE REVISION - 12/12/26", printed top right on changed pages. */
  revisionHeader?: string;
  /** Title for the PDF metadata. */
  title?: string;
  /** Leave page 1's number off, as Final Draft does. */
  hideFirstPageNumber?: boolean;
  /** Element ids whose lines are struck through (other scenes on sides). */
  struck?: Set<string>;
  /** Printed top left on every page, e.g. "SIDES - DAY 3 - TUE 9 FEB". */
  banner?: string;
}

export function printPages(pages: PrintPage[], o: PrintOptions): Uint8Array {
  const { layout } = o;
  const width = 8.5 * 72;
  const height = layout.height * 72;
  const doc = new jsPDF({ unit: 'pt', format: [width, height] });
  doc.setProperties({ title: o.title ?? 'Script' });
  doc.setFont('courier', 'normal');
  doc.setFontSize(12);
  const lineH = 72 / layout.linesPerInch;
  const charW = 72 / layout.charsPerInch;
  const left = 1.5 * 72;

  pages.forEach((p, i) => {
    if (i > 0) doc.addPage([width, height]);
    doc.setFont('courier', 'normal');
    if (!(o.hideFirstPageNumber && p.label === '1')) doc.text(`${p.label}.`, 7.5 * 72, 0.5 * 72 + 9, { align: 'right' });
    if (p.changed && o.revisionHeader) doc.text(o.revisionHeader, 7.5 * 72, 0.5 * 72 - 6, { align: 'right' });
    if (o.banner) doc.text(o.banner, left, 0.5 * 72 + 9);
    p.lines.forEach((l, n) => {
      if (!l.text) return;
      const y = layout.top * 72 + n * lineH + 9;
      doc.setFont('courier', l.type === 'scene_heading' ? 'bold' : 'normal');
      doc.text(l.text, left + l.indent * charW, y);
      doc.setFont('courier', 'normal');
      const id = l.elementId?.replace(/:cue$/, '');
      if (id && o.struck?.has(id)) {
        const x = left + l.indent * charW;
        doc.setDrawColor(90);
        doc.setLineWidth(0.8);
        doc.line(x, y - 4, x + l.text.length * charW, y - 4);
        doc.setDrawColor(0);
      }
      const num = l.type === 'scene_heading' && l.elementId ? o.sceneNumbers?.[l.elementId] : null;
      if (num) {
        doc.text(num, left - 0.75 * 72, y);
        doc.text(num, 7.5 * 72 + 0.1 * 72, y);
      }
      if (l.elementId && o.revised?.has(l.elementId)) doc.text('*', 7.5 * 72 + (num ? 0.55 : 0.25) * 72, y);
    });
  });
  return new Uint8Array(doc.output('arraybuffer'));
}

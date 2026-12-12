#!/usr/bin/env node
/**
 * Turn a Final Draft export into a pager test fixture.
 *
 *   node scripts/pager-fixture.mjs <name> <script.fdx> <script.pdf>
 *
 * Export both from the same Final Draft file (File > Save As > .fdx, and
 * File > Print to PDF, no watermark). Writes tests/pager/fixtures/<name>.fdx
 * and <name>.expected.json: the page count and the first body line of every
 * page as Final Draft printed it. `npm test -- pager` then compares our pages.
 */
import { readFileSync, writeFileSync, copyFileSync } from 'fs';
import path from 'path';

const [name, fdx, pdf] = process.argv.slice(2);
if (!name || !fdx || !pdf) {
  console.error('Usage: node scripts/pager-fixture.mjs <name> <script.fdx> <script.pdf>');
  process.exit(1);
}
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(pdf)), useSystemFonts: true }).promise;

// Body lines sit between the top and bottom margins (1in = 72pt by default).
const isHeader = (t) => /^\d+[A-Z]*\.?$/.test(t) || /^\(?CONTINUED\)?:?$/.test(t) || /^CONTINUED:\s*\(\d+\)$/.test(t) || /^\d+[A-Z]*$/.test(t);
const starts = [];
for (let p = 1; p <= doc.numPages; p++) {
  const page = await doc.getPage(p);
  const { height } = page.getViewport({ scale: 1 });
  const tc = await page.getTextContent();
  const rows = new Map();
  for (const it of tc.items) {
    if (!('str' in it) || !it.str.trim()) continue;
    const y = Math.round(height - it.transform[5]);
    const x = it.transform[4];
    if (y < 60 || y > height - 50) continue; // header (page number, revision line) and footer
    rows.set(y, [...(rows.get(y) ?? []), { x, s: it.str }]);
  }
  const ordered = [...rows.entries()].sort((a, b) => a[0] - b[0])
    .map(([, parts]) => parts.sort((a, b) => a.x - b.x).map((q) => q.s).join(' ').replace(/\s+/g, ' ').trim())
    // Scene numbers print in both margins: "12 INT. CAFE - DAY 12" -> "INT. CAFE - DAY"
    .map((t) => t.replace(/^\d+[A-Z]*\s+(.*?)\s+\d+[A-Z]*$/, '$1').replace(/\s*\*+$/, ''))
    .filter((t) => t && !isHeader(t));
  starts.push((ordered[0] ?? '').slice(0, 40));
}
const dir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../tests/pager/fixtures');
copyFileSync(fdx, path.join(dir, `${name}.fdx`));
writeFileSync(path.join(dir, `${name}.expected.json`), JSON.stringify({ source: path.basename(pdf), pages: doc.numPages, starts }, null, 2) + '\n');
console.log(`${name}: ${doc.numPages} pages`);

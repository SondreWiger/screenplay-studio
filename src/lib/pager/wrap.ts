/** Monospace word wrap, the way Final Draft wraps Courier. */

export function plainText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

/**
 * Wrap text to `width` characters (`firstWidth` for the first line). Breaks at
 * spaces, and after a hyphen when the word won't fit. Words longer than a line
 * are cut. Hard line breaks are kept.
 */
export function wrap(text: string, width: number, firstWidth = width): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    const max = () => (out.length === 0 ? firstWidth : width);
    const words = para.split(/ +/).filter((w, i, a) => w !== '' || (i === 0 && a.length === 1));
    for (let word of words) {
      for (;;) {
        const sep = line ? ' ' : '';
        if ((line + sep + word).length <= max()) { line += sep + word; break; }
        const room = max() - line.length - sep.length;
        const hy = word.lastIndexOf('-', room - 1);
        if (hy > 0 && room > 0) { out.push(line + sep + word.slice(0, hy + 1)); line = ''; word = word.slice(hy + 1); continue; }
        if (line) { out.push(line); line = ''; continue; }
        out.push(word.slice(0, max())); word = word.slice(max());
        if (!word) break;
      }
    }
    out.push(line);
  }
  return out;
}

/** Offsets just after each sentence end (., ?, ! and closing quotes or brackets, then a space). */
export function sentenceEnds(text: string): number[] {
  const ends: number[] = [];
  const re = /[.?!]+["')\]]*(?= +\S)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) ends.push(m.index + m[0].length);
  return ends;
}

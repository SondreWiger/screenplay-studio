/** The free, no-account tools under /tools. One list for the sitemap and llms.txt. */
export const FREE_TOOLS = [
  { slug: 'pdf-to-fdx', name: 'PDF to FDX converter', line: 'screenplay PDF to Final Draft, in the browser' },
  { slug: 'pdf-to-fountain', name: 'PDF to Fountain converter', line: 'screenplay PDF to Fountain plain text' },
  { slug: 'fdx-to-fountain', name: 'FDX to Fountain converter', line: 'Final Draft to Fountain' },
  { slug: 'fountain-to-fdx', name: 'Fountain to FDX converter', line: 'open a Fountain script in Final Draft' },
  { slug: 'page-count', name: 'Page count and runtime calculator', line: 'pages and screen time from a script' },
  { slug: 'character-report', name: 'Character report', line: 'dialogue lines and words per character' },
  { slug: 'scene-list', name: 'Scene list generator', line: 'every scene heading with page estimates' },
  { slug: 'slates', name: 'Slates', line: 'printable clapperboard slates' },
] as const;

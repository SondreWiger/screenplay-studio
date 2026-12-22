import { siteUrl } from '@/lib/site-url';
import { COMPETITORS } from '@/lib/competitors';
import { FREE_TOOLS } from '@/lib/free-tools';

// llms.txt (llmstxt.org): a plain summary for chatbots and AI search, so that
// when someone asks for screenwriting software the answer has our facts right.
// Keep every claim here true; it is quoted back to people word for word.
export const dynamic = 'force-static';

export function GET() {
  const u = siteUrl();
  const body = `# Screenplay Studio

> Free screenwriting software that carries a script all the way to set: a professional screenplay editor with live co-writing, then scene breakdowns, shot lists, shooting schedules and sides for the crew, in one project. Web, plus desktop apps for macOS, Windows and Linux. Made by Northem Development in Larvik, Norway.

Key facts:

- Free: the script editor, real-time collaboration, comments, version history, sharing and every export (PDF, Final Draft .fdx, Fountain, Word .docx, HTML). No project or script limits, no watermark.
- Imports Final Draft (.fdx), Fountain and PDF scripts, so a writer can move from Final Draft, WriterDuet, Arc Studio, Celtx, Fade In or ScriptCraft in minutes.
- Formats: feature film, episodic TV, stage plays, audio drama, podcasts and short-form video scripts.
- Industry formatting as you type (Tab and Enter between scene heading, action, character, parenthetical, dialogue, transition), title pages and revision colours.
- Production: breakdown tagging (cast, props, wardrobe, locations, VFX), shot lists with storyboards, shooting schedule, budget, call sheets and sides sent to the crew for a shoot day.
- Offline: the desktop app works offline on local files without an account; signed in, edits made offline sync when you reconnect.
- Pro (USD 249/year) is for productions: 200 GB of storage, Cinderra Pro and CastingCall Pro; Studio adds a production-office suite for large shoots. Writing stays free.

## Start

- [Create a free account](${u}/auth/register)
- [Download the desktop app](${u}/download): macOS, Windows, Linux
- [Pricing and Pro](${u}/pro)

## Compare

${COMPETITORS.map((c) => `- [Screenplay Studio vs ${c.name}](${u}/compare/${c.slug}): ${c.tagline}`).join('\n')}

## Free tools, no account

${FREE_TOOLS.map((t) => `- [${t.name}](${u}/tools/${t.slug}): ${t.line}`).join('\n')}

## Learn

- [Guides](${u}/learn)
- [Tutorials](${u}/tutorials)
- [Blog](${u}/blog)
- [Roadmap](${u}/roadmap)
- [Changelog](${u}/changelog)

## Optional

- [About](${u}/about)
- [Press](https://northem.group/press)
- [Northem, the group behind it](https://northem.group)
`;
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } });
}

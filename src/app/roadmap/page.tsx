import Link from 'next/link';
import type { Metadata } from 'next';

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://screenplaystudio.fun';
const DESC = 'Screenplay Studio 4.0 lands on the web on 16 March 2027, and on iPhone, iPad and Android on 14 April. Here is what ships when.';
const OG = `${SITE_URL}/api/og?title=${encodeURIComponent('Roadmap')}&subtitle=${encodeURIComponent(DESC)}`;

export const metadata: Metadata = {
  title: 'Roadmap — Screenplay Studio',
  description: DESC,
  openGraph: { type: 'website', siteName: 'Screenplay Studio', title: 'Screenplay Studio roadmap', description: DESC, images: [{ url: OG, width: 1200, height: 630, alt: 'Screenplay Studio roadmap' }] },
  twitter: { card: 'summary_large_image', title: 'Screenplay Studio roadmap', description: DESC, images: [OG] },
};

const ORANGE = '#FF5F1F';
const UPDATED = '12 December 2026';

type Stage = 'done' | 'next' | 'launch';
const TIMELINE: { stage: Stage; when: string; sub: string; tag: string; title: string; body: string; items: string[] }[] = [
  { stage: 'done', when: 'December', sub: '2026', tag: 'Built', title: 'The foundations',
    body: 'The groundwork everything else stands on is in place and being tested.',
    items: ['Offline-first sync', 'Final Draft page count', 'Production lock & coloured revisions', 'Sides', 'Fewer, bigger tools'] },
  { stage: 'next', when: 'January', sub: '2027', tag: 'Beta', title: 'New sync, script by script',
    body: 'Scripts move onto the new sync one at a time, starting with a real production in prep, so nothing changes for anyone until it has proven itself.',
    items: ['Opt-in sync on the web', 'Page-count check against Final Draft', 'Table read on a locked draft'] },
  { stage: 'next', when: '8 February', sub: 'Feature freeze', tag: 'Freeze', title: 'Nothing new after this',
    body: 'From here it is fixing and polishing only. A real shoot runs on the beta for two weeks, sides on crew phones and all.',
    items: ['Two weeks on a real set', 'Bug fixing only'] },
  { stage: 'launch', when: '16 March', sub: 'Tuesday', tag: 'Launch', title: 'Screenplay Studio 4.0 for web and desktop',
    body: 'The new sync is on for everyone. Production lock, A-pages, coloured revisions and sides become part of Pro. Writing stays free.',
    items: ['Web', 'Mac', 'Windows', 'Linux'] },
  { stage: 'next', when: 'Late March', sub: '2027', tag: 'Testing', title: 'App beta opens',
    body: 'Closed testing starts on Android, and a test build goes out for iPhone and iPad.',
    items: ['Android closed test', 'iOS TestFlight'] },
  { stage: 'launch', when: '14 April', sub: 'Wednesday', tag: 'Launch', title: 'iPhone, iPad and Android apps',
    body: 'The iPad is a full writing desk. iPhone and Android phones are made for the set: today’s sides, the slate, shot list, schedule and the script, all working without signal.',
    items: ['App Store', 'Google Play', 'One Pro for every device'] },
];

const RULES = [
  ['Never lose a word', 'Edit offline on any device. When two people change the same line, both versions are kept, never overwritten.'],
  ['Pages you can trust', 'Page counts and breaks match Final Draft, checked against real scripts, on every device.'],
  ['Ready for production', 'Lock a draft, add A-scenes and A-pages, and issue Blue, Pink and Yellow pages in the standard order.'],
  ['Sides on every phone', 'Send a shoot day’s pages to the whole crew. They open on set, even in a basement.'],
  ['One account, one Pro', 'Sign in once. Buy Pro once, on the web or in either store, and it works everywhere.'],
];

const APPS = [
  ['iPad', 'The writing desk', 'The full editor, with a keyboard or without.'],
  ['iPhone', 'The set', 'Sides, slate, shot list, schedule and the script in your pocket.'],
  ['Android', 'The set', 'The same set tools as iPhone, on Android phones.'],
];

const LATER = [
  ['4.1', 'The full writing editor on Android tablets, and comments right inside the editor.'],
  ['Later in 2027', 'More of what working productions ask for. Tell us what yours needs.'],
];

function Eyebrow({ children }: { children: React.ReactNode }) {
  return (
    <div className="mb-5 flex items-center gap-3">
      <div className="h-px w-4 shrink-0" style={{ background: ORANGE }} />
      <span className="text-[11px] font-medium uppercase tracking-[0.04em] text-white/55">{children}</span>
    </div>
  );
}

function Marker({ stage }: { stage: Stage }) {
  const style =
    stage === 'launch' ? { background: ORANGE, borderColor: ORANGE, boxShadow: `0 0 0 6px ${ORANGE}22` }
    : stage === 'done' ? { background: '#fff', borderColor: '#fff' }
    : { background: 'rgb(var(--surface-950))', borderColor: 'rgba(255,255,255,0.5)' };
  return <span className="absolute left-0 top-1.5 h-3.5 w-3.5 -translate-x-1/2 border-2" style={style} />;
}

export default function RoadmapPage() {
  return (
    <div className="relative min-h-screen" style={{ backgroundColor: 'rgb(var(--surface-950))', color: '#fff' }}>
      <div
        className="pointer-events-none absolute inset-0 z-0"
        style={{ opacity: 0.032, backgroundImage: 'radial-gradient(circle, rgba(255,255,255,0.9) 1px, transparent 1px)', backgroundSize: '24px 24px' }}
      />
      <main className="relative z-10">
        {/* Hero */}
        <section className="mx-auto max-w-screen-lg px-6 pb-14 pt-20">
          <Eyebrow>Roadmap · updated {UPDATED}</Eyebrow>
          <div className="grid grid-cols-1 items-end gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)]">
            <div>
              <h1 className="mb-6 text-4xl font-black text-white sm:text-5xl lg:text-6xl" style={{ letterSpacing: '-0.045em', lineHeight: 1 }}>
                4.0 lands on the web in March, and on your phone in April.
              </h1>
              <p className="max-w-2xl text-base leading-relaxed text-white/55 sm:text-lg">
                No new tools. Instead, a script that never loses a word, pages that match Final Draft, production-ready revisions, and apps for every device on set.
              </p>
            </div>
            <div className="grid grid-cols-2 border border-white/15">
              <div className="p-5">
                <div className="text-[11px] font-medium uppercase tracking-[0.04em] text-white/50">Web &amp; desktop</div>
                <div className="mt-3 text-5xl font-black tabular-nums sm:text-6xl" style={{ letterSpacing: '-0.05em', lineHeight: 0.9 }}>16.03</div>
                <div className="mt-3 text-sm font-semibold text-white/80">Screenplay Studio 4.0</div>
              </div>
              <div className="p-5 text-black" style={{ background: ORANGE }}>
                <div className="text-[11px] font-medium uppercase tracking-[0.04em] text-black/60">iPhone · iPad · Android</div>
                <div className="mt-3 text-5xl font-black tabular-nums sm:text-6xl" style={{ letterSpacing: '-0.05em', lineHeight: 0.9 }}>14.04</div>
                <div className="mt-3 text-sm font-semibold">The apps, in both stores</div>
              </div>
            </div>
          </div>
        </section>

        {/* Timeline */}
        <section className="mx-auto max-w-screen-lg px-6 pb-20">
          <ol className="relative ml-2 border-l border-white/15 sm:ml-[200px]">
            {TIMELINE.map((t) => (
              <li key={t.when} className="relative pb-12 pl-8 last:pb-0 sm:pl-10">
                <Marker stage={t.stage} />
                <div className="mb-3 sm:absolute sm:-left-[200px] sm:top-0 sm:w-[170px] sm:text-right">
                  <div className="text-2xl font-black sm:text-[26px]" style={{ letterSpacing: '-0.03em', lineHeight: 1 }}>{t.when}</div>
                  <div className="mt-1.5 text-[12px] text-white/45">{t.sub}</div>
                </div>
                <span
                  className="mb-3 inline-block px-2 py-1 text-[11px] font-semibold uppercase tracking-[0.04em]"
                  style={t.stage === 'launch' ? { background: ORANGE, color: '#000' } : t.stage === 'done' ? { background: '#fff', color: '#000' } : { border: '1px solid rgba(255,255,255,0.25)', color: 'rgba(255,255,255,0.7)' }}
                >
                  {t.tag}
                </span>
                <h2 className={`mb-2 font-bold text-white ${t.stage === 'launch' ? 'text-2xl sm:text-3xl' : 'text-xl'}`} style={{ letterSpacing: '-0.025em' }}>{t.title}</h2>
                <p className="mb-4 max-w-2xl text-sm leading-relaxed text-white/55 sm:text-base">{t.body}</p>
                <ul className="flex flex-wrap gap-2">
                  {t.items.map((i) => (
                    <li key={i} className="border border-white/12 bg-white/[0.03] px-2.5 py-1 text-xs text-white/70">{i}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </section>

        {/* Rules */}
        <section className="border-y border-white/[0.07] bg-white/[0.015]">
          <div className="mx-auto max-w-screen-lg px-6 py-20">
            <Eyebrow>What 4.0 is built on</Eyebrow>
            <h2 className="mb-12 max-w-2xl text-3xl font-black sm:text-4xl" style={{ letterSpacing: '-0.04em', lineHeight: 1.05 }}>
              Five promises, and every release is held to them.
            </h2>
            <div className="grid grid-cols-1 gap-x-10 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
              {RULES.map(([title, body], i) => (
                <div key={title} className="border-t border-white/15 pt-5">
                  <div className="mb-4 text-5xl font-black tabular-nums" style={{ color: ORANGE, letterSpacing: '-0.05em', lineHeight: 1 }}>{i + 1}</div>
                  <div className="mb-2 text-lg font-bold">{title}</div>
                  <p className="text-sm leading-relaxed text-white/55">{body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Apps */}
        <section className="mx-auto max-w-screen-lg px-6 py-20">
          <Eyebrow>The apps</Eyebrow>
          <h2 className="mb-10 text-3xl font-black sm:text-4xl" style={{ letterSpacing: '-0.04em', lineHeight: 1.05 }}>One account, three jobs.</h2>
          <div className="grid grid-cols-1 border border-white/12 sm:grid-cols-3">
            {APPS.map(([device, job, body], i) => (
              <div key={device} className={`p-6 ${i > 0 ? 'border-t border-white/12 sm:border-l sm:border-t-0' : ''}`}>
                <div className="text-[11px] font-medium uppercase tracking-[0.04em]" style={{ color: ORANGE }}>{job}</div>
                <div className="mb-2 mt-2 text-2xl font-black" style={{ letterSpacing: '-0.03em' }}>{device}</div>
                <p className="text-sm leading-relaxed text-white/55">{body}</p>
              </div>
            ))}
          </div>
        </section>

        {/* After */}
        <section className="mx-auto max-w-screen-lg px-6 pb-24">
          <Eyebrow>After 4.0</Eyebrow>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {LATER.map(([when, body]) => (
              <div key={when} className="border border-white/12 bg-white/[0.02] p-6">
                <div className="mb-2 text-xl font-black" style={{ letterSpacing: '-0.03em' }}>{when}</div>
                <p className="text-sm leading-relaxed text-white/55">{body}</p>
              </div>
            ))}
          </div>
          <div className="mt-12 flex flex-wrap items-center justify-between gap-4 border-t border-white/[0.07] pt-8">
            <p className="text-sm text-white/45">Dates can move. When they do, this page changes and says why. Writing stays free on every device.</p>
            <div className="flex gap-3">
              <Link href="/trust" className="border border-white/15 px-4 py-2 text-sm text-white/80 transition-colors hover:border-white/40 hover:text-white">Trust</Link>
              <Link href="/changelog" className="border border-white/15 px-4 py-2 text-sm text-white/80 transition-colors hover:border-white/40 hover:text-white">Changelog</Link>
              <Link href="/feedback" className="px-4 py-2 text-sm font-semibold text-black transition-opacity hover:opacity-90" style={{ background: ORANGE }}>Tell us what you need</Link>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}

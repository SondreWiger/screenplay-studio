import { siteUrl } from '@/lib/site-url';
import Link from 'next/link';
import type { Metadata } from 'next';
import ContributorsList from '@/components/ContributorsList';
import { isOpenSourceEnabled } from '@/lib/site-settings';

export async function generateMetadata(): Promise<Metadata> {
  const oss = await isOpenSourceEnabled();
  const SITE_URL = siteUrl();
  const desc = oss
    ? 'Why we built an open-source screenwriting suite — and where we want to take it.'
    : 'Why we built Screenplay Studio — and where we want to take it.';
  return {
    title: 'About — Screenplay Studio',
    description: desc,
    openGraph: {
      type: 'website',
      siteName: 'Screenplay Studio',
      title: 'About Screenplay Studio',
      description: desc,
      images: [
        {
          url: `${SITE_URL}/api/og?title=${encodeURIComponent('About Screenplay Studio')}&subtitle=${encodeURIComponent(desc)}`,
          width: 1200,
          height: 630,
          alt: 'About Screenplay Studio',
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: 'About Screenplay Studio',
      description: desc,
      images: [`${SITE_URL}/api/og?title=${encodeURIComponent('About Screenplay Studio')}&subtitle=${encodeURIComponent(desc)}`],
    },
  };
}

const ORANGE = '#FF5F1F';

function Rule() {
  return (
    <div className="max-w-screen-lg mx-auto px-6">
      <div className="h-px" style={{ background: 'rgba(255,255,255,0.07)' }} />
    </div>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return (
    <span className="text-[11px] font-medium uppercase tracking-[0.04em] text-white/55">
      {children}
    </span>
  );
}

function Eyebrow({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 mb-5">
      <div className="w-4 h-px shrink-0" style={{ background: ORANGE }} />
      <Label>{children}</Label>
    </div>
  );
}

const TIMELINE = [
  { year: '2025', label: 'The idea', detail: 'Work on the concept starts: one place for the script and everything that gets built on it.' },
  { year: '2026', label: 'The product', detail: 'Screenplay Studio as it is now gets built and released: the script editor, live co-writing, breakdowns, shot lists, schedules and the desktop apps.' },
  { year: '2027', label: 'Next', detail: 'Version 4.0 on the web and desktop is planned for 16 March, and the iPhone, iPad and Android apps for 14 April.' },
];

export default async function AboutPage() {
  const oss = await isOpenSourceEnabled();
  return (
    <div className="min-h-screen relative" style={{ backgroundColor: 'rgb(var(--surface-950))', color: '#fff' }}>

      {/* dot-grid texture */}
      <div
        className="absolute inset-0 pointer-events-none z-0"
        style={{
          opacity: 0.032,
          backgroundImage: 'radial-gradient(circle, rgba(255,255,255,0.9) 1px, transparent 1px)',
          backgroundSize: '24px 24px',
        }}
      />

      <main className="relative z-10">

        {/* ── Hero ──────────────────────────────────────────── */}
        <section className="max-w-screen-lg mx-auto px-6 pt-20 pb-16">
          <Eyebrow>About</Eyebrow>
          <h1
            className="text-4xl sm:text-5xl lg:text-6xl font-bold text-white mb-6"
            style={{ letterSpacing: '-0.04em', lineHeight: 1.05 }}
          >
            MADE FOR WRITERS.
            <br />
            <span style={{ color: ORANGE }}>BUILT FOR PRODUCTION.</span>
          </h1>
          <p className="text-base sm:text-lg text-white/45 max-w-2xl leading-relaxed">
            {oss
              ? 'Script to screen, in one workspace. An open-source production tool for writers, directors, and crews of every format — because the standard setup is fragmented, expensive, and slower than it needs to be.'
              : 'Script to screen, in one workspace. A production tool for writers, directors, and crews of every format — because the standard setup is fragmented, expensive, and slower than it needs to be.'}
          </p>
        </section>

        <Rule />

        {/* ── Why we built this ──────────────────────────────── */}
        <section className="max-w-screen-lg mx-auto px-6 py-16">
          <Eyebrow>The Why</Eyebrow>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-start">
            <div>
              <h2 className="text-2xl sm:text-3xl font-bold text-white mb-5" style={{ letterSpacing: '-0.03em' }}>
                The standard setup is worse than it needs to be
              </h2>
              <div className="space-y-4 text-sm sm:text-base text-white/50 leading-relaxed">
                <p>
                  The usual setup: a paid script editor for formatting. A spreadsheet for the schedule. Another one for the budget. A notes app for the characters. Your inbox for the feedback rounds. Screenplay Studio puts all of it in one place — not because &quot;all-in-one&quot; is a marketing phrase, but because that fragmented setup genuinely wastes time that should go into the work.
                </p>
                <p>
                  We built Screenplay Studio because that should not be the default. A student in Larvik writing their first short film deserves the same toolset as a production company in Los Angeles. Format should not determine access.
                </p>
                {oss && (
                <p>
                  The platform is open-source. The code is on GitHub. Anyone can inspect it, contribute to it, or run their own instance. We believe transparency and community ownership produce better software than any closed product roadmap ever will.
                </p>
                )}
              </div>
            </div>
            <div className="space-y-4">
              {[
                { q: 'Who is this for?', a: 'Writers, directors, producers, stage companies, podcasters, content creators — anyone who uses a script as the foundation of their work.' },
                { q: 'Is it really free?', a: 'The core platform is free with no time limit. Pro is optional: production lock and coloured revisions, sides to the crew, 200 GB of storage, and Pro in Cinderra and CastingCall.' },
                { q: 'What formats do you support?', a: 'Feature film, TV (episodic & pilot), audio drama, stage play, podcast, and content creation (YouTube, TikTok). Live broadcast production lives in TVOS.' },
              ].map(({ q, a }) => (
                <div key={q} className="rounded-xl p-5" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)' }}>
                  <p className="text-xs font-bold text-white/60 mb-1.5">{q}</p>
                  <p className="text-sm text-white/45 leading-relaxed">{a}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <Rule />

        {/* ── What this actually is ──────────────────────────── */}
        <section className="max-w-screen-lg mx-auto px-6 py-16">
          <Eyebrow>The honest version</Eyebrow>
          <div className="max-w-2xl space-y-6">
            <p className="text-base sm:text-lg text-white/60 leading-relaxed">
              The script is just the start of a production. Breakdown, schedule, budget, casting, crew — all of it flows from the same document, and all of it usually lives in a dozen different places.
            </p>
            <p className="text-base sm:text-lg text-white/50 leading-relaxed">
              The platform supports film, TV, audio drama, stage, podcast, and content creation because the core problem is the same across all of them. Screenplay Studio carries the production from first draft to final wrap — in one workspace.
            </p>
            <p className="text-base sm:text-lg text-white/45 leading-relaxed">
              No investor roadmap. No enterprise pivot. Built by one developer in Norway and shaped by the people who actually use it. That is the whole model.
            </p>
          </div>
        </section>

        <Rule />

        {/* ── Timeline ───────────────────────────────────────── */}
        <section className="max-w-screen-lg mx-auto px-6 py-16">
          <Eyebrow>History</Eyebrow>
          <h2 className="text-2xl sm:text-3xl font-bold text-white mb-10" style={{ letterSpacing: '-0.03em' }}>
            How we got here
          </h2>
          <div className="relative">
            {/* Vertical line */}
            <div className="absolute left-[5.5rem] top-0 bottom-0 w-px hidden sm:block" style={{ background: 'rgba(255,255,255,0.07)' }} />
            <div className="space-y-8">
              {TIMELINE.map((t) => (
                <div key={t.year} className="flex gap-6 sm:gap-10 items-start">
                  <div className="shrink-0 w-20 text-right">
                    <span
                      className="text-sm font-semibold"
                      style={{ color: t.year === '2026' ? ORANGE : 'rgba(255,255,255,0.45)' }}
                    >
                      {t.year}
                    </span>
                  </div>
                  {/* Dot */}
                  <div className="shrink-0 w-2.5 h-2.5 rounded-full mt-1 hidden sm:block" style={{ background: t.year === '2026' ? ORANGE : 'rgba(255,255,255,0.2)' }} />
                  <div>
                    <p className="text-sm font-semibold text-white mb-1">{t.label}</p>
                    <p className="text-xs text-white/50 leading-relaxed">{t.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <Rule />

        {/* ── What's next ────────────────────────────────────── */}
        <section className="max-w-screen-lg mx-auto px-6 py-16">
          <Eyebrow>Roadmap</Eyebrow>
          <h2 className="text-2xl sm:text-3xl font-bold text-white mb-5" style={{ letterSpacing: '-0.03em' }}>
            Where we are going
          </h2>
          <p className="text-sm text-white/45 max-w-2xl leading-relaxed mb-8">
            The platform is under active development. This is what comes next. Dates and progress are on the roadmap page.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-2xl">
            {[
              'Offline sync that merges: the same script edited on two devices, and no lost words',
              'Page numbers that match on every device, checked against Final Draft before launch',
              'iPhone, iPad and Android apps, with sides that open on set without signal',
              'One Pro that works everywhere, bought on the web or in either app store',
            ].map((item, i) => (
              <div key={i} className="flex items-start gap-3 text-xs text-white/45 leading-relaxed">
                <span className="mt-0.5 shrink-0 w-4 h-4 rounded-full flex items-center justify-center text-[11px] font-semibold text-white" style={{ background: ORANGE + '30', color: ORANGE }}>
                  {i + 1}
                </span>
                {item}
              </div>
            ))}
          </div>
        </section>

        <Rule />

        {/* ── Contributors ───────────────────────────────────── */}
        {oss && (
        <section className="max-w-screen-lg mx-auto px-6 py-16">
          <Eyebrow>Contributors · Open Source</Eyebrow>
          <h2 className="text-2xl sm:text-3xl font-bold text-white mb-3" style={{ letterSpacing: '-0.03em' }}>
            Built by the community
          </h2>
          <p className="text-sm text-white/50 max-w-xl leading-relaxed mb-8">
            Screenplay Studio is open source. These are the people who have contributed to the codebase, design, documentation, and community.
          </p>
          <ContributorsList />
          <div className="mt-8">
            <Link href="/contribute" className="inline-flex items-center gap-1.5 text-xs font-medium uppercase tracking-[0.04em] transition-colors hover:opacity-80" style={{ color: ORANGE }}>
              Want to contribute? →
            </Link>
          </div>
        </section>
        )}

        {oss && <Rule />}

        {/* ── CTA ────────────────────────────────────────────── */}
        <section className="max-w-screen-lg mx-auto px-6 py-16 text-center">
          <h2 className="text-3xl sm:text-4xl font-bold text-white mb-4" style={{ letterSpacing: '-0.04em' }}>
            Just try it.
          </h2>
          <p className="text-sm text-white/50 mb-8">Free. No card. No time limit.</p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            <Link
              href="/auth/register"
              className="px-6 py-3 text-sm font-semibold text-white uppercase tracking-tight transition-opacity hover:opacity-90"
              style={{ background: ORANGE }}
            >
              Get Started Free
            </Link>
            <Link
              href="/community"
              className="px-6 py-3 text-sm font-semibold text-white/50 hover:text-white transition-colors border border-white/10 hover:border-white/20 rounded-md"
            >
              Join the Community →
            </Link>
          </div>
        </section>

      </main>

      {/* Footer */}
      <footer className="relative z-10 border-t" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
        <div className="max-w-screen-lg mx-auto px-6 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 flex items-center justify-center shrink-0" style={{ background: ORANGE }}>
              <span className="font-semibold text-white text-[11px]" style={{ letterSpacing: '-0.04em' }}>SS</span>
            </div>
            <span className="text-xs text-white/45">
              {oss ? 'Screenplay Studio — open-source & free' : 'Screenplay Studio'}
            </span>
          </div>
          <div className="flex flex-col gap-2">
            <p className="text-[11px] text-white/55 uppercase tracking-[0.04em]">Shoutout to</p>
            <div className="flex flex-wrap items-center gap-3">
              <a href="https://sergioedup.com/" target="_blank" rel="noopener noreferrer" className="opacity-60 hover:opacity-100 transition-opacity">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="https://sergioedup.com/images/png/sep_badge.png" alt="SergioEduP.com 88x31 Badge" style={{ imageRendering: 'pixelated', height: '31px', width: '88px' }} />
              </a>
            </div>
          </div>
          <div className="flex items-center gap-5 flex-wrap">
            <Link href="/blog" className="text-xs text-white/45 hover:text-white/50 transition-colors">Blog</Link>
            <Link href="/legal/privacy" className="text-xs text-white/45 hover:text-white/50 transition-colors">Privacy</Link>
            <Link href="/legal/terms" className="text-xs text-white/45 hover:text-white/50 transition-colors">Terms</Link>
            <span className="text-white/10">·</span>
            <a
              href="https://dev.northem.group/"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[11px] uppercase tracking-[0.04em] transition-colors text-brand-500/60 hover:text-brand-500"
            >
              Northem Development ♥ Larvik
            </a>
          </div>
        </div>
      </footer>

    </div>
  );
}

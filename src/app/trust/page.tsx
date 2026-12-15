import Link from 'next/link';
import type { Metadata } from 'next';

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL?.startsWith('https://') ? process.env.NEXT_PUBLIC_SITE_URL : 'https://screenplaystudio.fun';
const DESC = 'What Screenplay Studio promises about your script: never losing a word, pages you can trust, revisions a production office expects, and your work staying yours.';
const OG = `${SITE_URL}/api/og?title=${encodeURIComponent('Trust')}&subtitle=${encodeURIComponent(DESC)}`;

export const metadata: Metadata = {
  title: 'Trust — Screenplay Studio',
  description: DESC,
  alternates: { canonical: `${SITE_URL}/trust` },
  openGraph: { type: 'website', siteName: 'Screenplay Studio', title: 'Screenplay Studio trust', description: DESC, images: [{ url: OG, width: 1200, height: 630, alt: 'Screenplay Studio trust' }] },
  twitter: { card: 'summary_large_image', title: 'Screenplay Studio trust', description: DESC, images: [OG] },
};

const ORANGE = '#FF5F1F';
const UPDATED = '15 December 2026';

type State = 'live' | 'beta' | 'measuring' | 'april';
const STATE_LABEL: Record<State, string> = { live: 'Built', beta: 'Beta in January', measuring: 'Being measured', april: 'Apps in April' };

/** The five rules of 4.0, with where each one honestly stands today. */
const PROMISES: { title: string; state: State; body: string; how: string[] }[] = [
  {
    title: 'Never lose a word', state: 'beta',
    body: 'Every edit is a small, numbered operation, saved on your device first and sent when there is signal. Nothing is ever overwritten by whoever saved last.',
    how: ['Works offline on every device', 'Two edits to the same line are merged, or both kept side by side', 'One shared test suite for web, iPhone, iPad and Android'],
  },
  {
    title: 'Pages you can trust', state: 'measuring',
    body: 'One pager on the server decides where every page breaks, using Final Draft’s rules. Every device shows the same page numbers, because none of them guess.',
    how: ['US Letter and A4', 'Eighths per scene for the schedule', 'Checked against real Final Draft scripts before launch'],
  },
  {
    title: 'Revisions like a production office', state: 'live',
    body: 'Lock the script and scene numbers and pages freeze. New scenes become 12A, new pages 34A, cut scenes stay as OMITTED.',
    how: ['White, Blue, Pink, Yellow, Green, Goldenrod, Buff, Salmon, Cherry', 'Asterisks in the margin, revision header on every changed page', 'Print only the changed pages'],
  },
  {
    title: 'Sides on every phone', state: 'april',
    body: 'Send a shoot day’s pages to the whole crew. Other scenes are struck through, and the pages open on set even in a basement with no signal.',
    how: ['Picked from the shoot day', 'PDF for anyone without the app', 'Kept on the phone for offline use'],
  },
  {
    title: 'One account, one Pro', state: 'april',
    body: 'Sign in once. Buy Pro on the web, in the App Store or on Google Play, and it works everywhere you sign in. Writing stays free on every device.',
    how: ['Store purchases are checked with Apple and Google, never taken on the device’s word', 'A purchase belongs to one account', 'Manage it where you bought it'],
  },
];

/** The bar 4.0 has to clear before it ships (from the 4.0 plan). */
const BAR: [string, string][] = [
  ['0', 'lost-edit reports in the beta'],
  ['18/20', 'test scripts page-exact with Final Draft'],
  ['1', 'real shoot day run on 4.0'],
  ['99.5%', 'crash-free sessions on every app'],
];

/** Plain facts about your work. Each one links to the policy that says it in full. */
const YOURS: { title: string; body: string; href: string; link: string }[] = [
  { title: 'Your script is yours', body: 'We claim no rights to what you write. Not a licence, not a share, nothing.', href: '/legal/terms', link: 'Terms' },
  { title: 'No AI training. Ever.', body: 'Your scripts are never used to train AI, by us or anyone we work with, and the AI script analysis tool is gone in 4.0.', href: '/legal/privacy', link: 'Privacy' },
  { title: 'Never sold', body: 'We don’t sell personal data or share your work with advertisers or data brokers.', href: '/legal/privacy', link: 'Privacy' },
  { title: 'Leave any time', body: 'Export to Final Draft (FDX), Fountain, PDF, Word or HTML, and download all of your data from settings.', href: '/legal/data-processing', link: 'Your data' },
  { title: 'Delete means deleted', body: 'Deleting your account removes it and everything you own, on every device, from the web or the apps.', href: '/legal/privacy', link: 'Privacy' },
  { title: 'Locked by default', body: 'Who can read a project is enforced inside the database for every request, not only in the app.', href: '/legal/security', link: 'Security' },
];

function Eyebrow({ children }: { children: React.ReactNode }) {
  return (
    <div className="mb-5 flex items-center gap-3">
      <div className="h-px w-4 shrink-0" style={{ background: ORANGE }} />
      <span className="text-[11px] font-medium uppercase tracking-[0.04em] text-white/55">{children}</span>
    </div>
  );
}

function Chip({ state }: { state: State }) {
  const style = state === 'live' ? { background: '#fff', color: '#000' }
    : state === 'april' ? { background: ORANGE, color: '#000' }
    : { border: '1px solid rgba(255,255,255,0.25)', color: 'rgba(255,255,255,0.75)' };
  return <span className="inline-block px-2 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.06em]" style={style}>{STATE_LABEL[state]}</span>;
}

export default function TrustPage() {
  return (
    <div className="relative min-h-screen" style={{ backgroundColor: 'rgb(var(--surface-950))', color: '#fff' }}>
      <div
        className="pointer-events-none absolute inset-0 z-0"
        style={{ opacity: 0.032, backgroundImage: 'radial-gradient(circle, rgba(255,255,255,0.9) 1px, transparent 1px)', backgroundSize: '24px 24px' }}
      />
      <main className="relative z-10">
        {/* Hero */}
        <section className="mx-auto max-w-screen-lg px-6 pb-16 pt-20">
          <Eyebrow>Trust · updated {UPDATED}</Eyebrow>
          <h1 className="mb-6 max-w-4xl text-5xl font-black sm:text-6xl lg:text-7xl" style={{ letterSpacing: '-0.05em', lineHeight: 0.95 }}>
            A writer stays with a tool that never loses a word.
          </h1>
          <p className="max-w-2xl text-base leading-relaxed text-white/55 sm:text-lg">
            Screenplay Studio 4.0 adds no new tools. It is built to be trusted with the script: on every device, offline, and in a production office.
            These are the promises, and where each one stands today.
          </p>
        </section>

        {/* The five promises */}
        <section className="mx-auto max-w-screen-lg px-6 pb-20">
          <ol className="border-t border-white/15">
            {PROMISES.map((p, i) => (
              <li key={p.title} className="grid grid-cols-1 gap-6 border-b border-white/15 py-10 md:grid-cols-[120px_minmax(0,1fr)_minmax(0,300px)]">
                <div className="font-black tabular-nums" style={{ color: ORANGE, fontSize: 88, letterSpacing: '-0.06em', lineHeight: 0.8 }}>
                  {String(i + 1).padStart(2, '0')}
                </div>
                <div>
                  <div className="mb-3"><Chip state={p.state} /></div>
                  <h2 className="mb-3 text-2xl font-black sm:text-3xl" style={{ letterSpacing: '-0.035em', lineHeight: 1.05 }}>{p.title}</h2>
                  <p className="max-w-xl text-sm leading-relaxed text-white/60 sm:text-base">{p.body}</p>
                </div>
                <ul className="space-y-2 self-end border-l border-white/10 pl-5">
                  {p.how.map((h) => (
                    <li key={h} className="font-mono text-[12px] leading-relaxed text-white/55">— {h}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </section>

        {/* The bar */}
        <section className="border-y border-white/[0.07] bg-white/[0.015]">
          <div className="mx-auto max-w-screen-lg px-6 py-20">
            <Eyebrow>The bar 4.0 has to clear</Eyebrow>
            <h2 className="mb-12 max-w-2xl text-3xl font-black sm:text-4xl" style={{ letterSpacing: '-0.04em', lineHeight: 1.05 }}>
              It ships when all four are true. Not before.
            </h2>
            <div className="grid grid-cols-2 border border-white/15 lg:grid-cols-4">
              {BAR.map(([n, label], i) => (
                <div key={label} className={`p-6 ${i > 0 ? 'border-white/15 lg:border-l' : ''} ${i % 2 ? 'border-l' : ''} ${i > 1 ? 'border-t lg:border-t-0' : ''}`}>
                  <div className="text-5xl font-black tabular-nums sm:text-6xl" style={{ letterSpacing: '-0.055em', lineHeight: 0.9, color: i === 0 ? ORANGE : '#fff' }}>{n}</div>
                  <div className="mt-4 text-sm text-white/60">{label}</div>
                </div>
              ))}
            </div>
            <p className="mt-6 text-sm text-white/40">Launch dates are on the <Link href="/roadmap" className="underline decoration-white/30 underline-offset-4 hover:text-white">roadmap</Link>. If a number isn’t met, the date moves and the roadmap says why.</p>
          </div>
        </section>

        {/* Your work */}
        <section className="mx-auto max-w-screen-lg px-6 py-20">
          <Eyebrow>Your work</Eyebrow>
          <h2 className="mb-12 max-w-2xl text-3xl font-black sm:text-4xl" style={{ letterSpacing: '-0.04em', lineHeight: 1.05 }}>Six things that are true today.</h2>
          <div className="grid grid-cols-1 gap-x-10 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
            {YOURS.map((y, i) => (
              <div key={y.title} className="border-t border-white/15 pt-5">
                <div className="mb-3 font-mono text-[11px] text-white/40">{String(i + 1).padStart(2, '0')}</div>
                <div className="mb-2 text-lg font-bold">{y.title}</div>
                <p className="mb-3 text-sm leading-relaxed text-white/55">{y.body}</p>
                <Link href={y.href} className="font-mono text-[11px] uppercase tracking-[0.06em] hover:text-white" style={{ color: ORANGE }}>{y.link} →</Link>
              </div>
            ))}
          </div>
        </section>

        {/* Report */}
        <section className="mx-auto max-w-screen-lg px-6 pb-24">
          <div className="grid grid-cols-1 border border-white/15 md:grid-cols-[minmax(0,1fr)_auto]">
            <div className="p-8">
              <div className="mb-2 text-[11px] font-medium uppercase tracking-[0.04em] text-white/50">Found a hole?</div>
              <div className="mb-2 text-2xl font-black" style={{ letterSpacing: '-0.03em' }}>Tell us before anyone else.</div>
              <p className="max-w-xl text-sm leading-relaxed text-white/55">
                Report security problems to <a href="mailto:security@screenplaystudio.fun" className="text-white underline decoration-white/30 underline-offset-4">security@screenplaystudio.fun</a>.
                We answer, fix, and credit you if you want. Lost a word, or saw pages that don’t match? That counts too: it is the bar above.
              </p>
            </div>
            <div className="flex flex-col justify-center gap-3 border-t border-white/15 p-8 md:border-l md:border-t-0">
              <Link href="/legal/security" className="border border-white/15 px-4 py-2 text-center text-sm text-white/80 transition-colors hover:border-white/40 hover:text-white">Security policy</Link>
              <Link href="/feedback" className="px-4 py-2 text-center text-sm font-semibold text-black transition-opacity hover:opacity-90" style={{ background: ORANGE }}>Report a lost edit</Link>
            </div>
          </div>
          <p className="mt-10 font-mono text-[11px] uppercase tracking-[0.06em] text-white/30">
            Screenplay Studio · made by <a href="https://dev.northem.group/" target="_blank" rel="noopener noreferrer" className="hover:text-white/60">Northem Development</a>
          </p>
        </section>
      </main>
    </div>
  );
}

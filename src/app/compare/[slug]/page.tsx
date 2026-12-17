import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { siteUrl } from '@/lib/site-url';
import { COMPETITORS, competitor } from '@/lib/competitors';

const ORANGE = '#FF5F1F';

export function generateStaticParams() {
  return COMPETITORS.map((c) => ({ slug: c.slug }));
}

export function generateMetadata({ params }: { params: { slug: string } }): Metadata {
  const c = competitor(params.slug);
  if (!c) return {};
  // A free tool can't be undercut on price; the pitch is what it leaves out.
  const title = c.openSource
    ? `Screenplay Studio vs ${c.name}: free, with co-writing and production tools`
    : `Free ${c.name} alternative: Screenplay Studio vs ${c.name}`;
  const description = c.openSource
    ? `${c.name} is a free, open-source desktop editor. Compare it with Screenplay Studio: live co-writing, every device, breakdowns, schedules and sides, also free.`
    : `Looking for a free ${c.name} alternative? Compare price, free-plan limits and production tools, and move your script across in a few minutes.`;
  const og = `${siteUrl()}/api/og?title=${encodeURIComponent(`vs ${c.name}`)}&subtitle=${encodeURIComponent(c.openSource ? 'Free, with the whole production' : `A free ${c.name} alternative`)}`;
  return {
    title,
    description,
    alternates: { canonical: `/compare/${c.slug}` },
    openGraph: { type: 'article', title, description, images: [{ url: og, width: 1200, height: 630, alt: title }] },
    twitter: { card: 'summary_large_image', title, description, images: [og] },
  };
}

// What Screenplay Studio gives free, in the same words on every page.
const OURS = [
  'No limit on projects or scripts',
  'Live co-writing with a link, edit rights included',
  'Import .fdx, Fountain and PDF; export those and DOCX with no watermark',
  'Scene breakdown, shot lists, schedule and budget in the same project',
  'Corkboard, beat sheets and character bible',
];

export default function VsPage({ params }: { params: { slug: string } }) {
  const c = competitor(params.slug);
  if (!c) notFound();
  const others = COMPETITORS.filter((o) => o.slug !== c.slug);
  const faq = [
    { q: c.openSource ? `Is Screenplay Studio free like ${c.name}?` : `Is Screenplay Studio really a free ${c.name} alternative?`, a: `Yes. Writing, collaboration and every export format are free with no project limit. ${c.name}'s free option: ${c.freePlan}` },
    { q: `Can I open my ${c.name} scripts?`, a: c.switchSteps.join(' ') },
    { q: 'Can I still send an .fdx to a producer?', a: 'Yes. Export to Final Draft (.fdx) from any project, as often as you like, on the free plan.' },
  ];

  return (
    <div className="min-h-screen" style={{ background: 'rgb(var(--surface-950))', color: '#fff' }}>
      <main className="max-w-screen-lg mx-auto px-6 py-16">
        <nav className="text-xs text-white/40 mb-10">
          <Link href="/compare" className="hover:text-white/70">Compare</Link> <span className="mx-1">/</span> {c.name}
        </nav>

        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] mb-4" style={{ color: ORANGE }}>
          {c.openSource ? `${c.name} alternative` : `Free ${c.name} alternative`}
        </p>
        <h1 className="text-4xl sm:text-6xl font-black uppercase leading-[0.9] mb-6" style={{ letterSpacing: '-0.04em' }}>
          Screenplay Studio<br /><span className="text-white/35">vs {c.name}</span>
        </h1>
        <p className="text-base text-white/60 max-w-2xl leading-relaxed mb-8">{c.tagline} Screenplay Studio writes to the same industry format, costs nothing, and keeps going after the script: breakdowns, shot lists, schedules and budgets in one project.</p>
        <div className="flex flex-wrap items-center gap-4 mb-16">
          <Link href={`/auth/register?from=vs-${c.slug}`} className="px-5 py-3 text-sm font-semibold text-white" style={{ background: ORANGE }}>
            Bring your script over, free →
          </Link>
          <Link href="/tools" className="text-sm text-white/60 hover:text-white">Or convert a file without an account</Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 border border-white/10 mb-16">
          <section className="p-6 md:border-r border-white/10">
            <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-white/40 mb-1">01 · {c.name}</p>
            <p className="text-sm text-white/70 mb-5">{c.price}</p>
            <p className="text-xs font-semibold uppercase tracking-[0.06em] text-white/50 mb-3">Where it is better</p>
            <ul className="space-y-2 mb-6">
              {c.pros.map((p) => <li key={p} className="text-sm text-white/70">+ {p}</li>)}
            </ul>
            <p className="text-xs font-semibold uppercase tracking-[0.06em] text-white/50 mb-3">Where it stops</p>
            <ul className="space-y-2">
              {c.cons.map((p) => <li key={p} className="text-sm text-white/50">− {p}</li>)}
            </ul>
          </section>
          <section className="p-6 border-t md:border-t-0 border-white/10">
            <p className="font-mono text-[11px] uppercase tracking-[0.12em] mb-1" style={{ color: ORANGE }}>02 · Screenplay Studio</p>
            <p className="text-sm text-white/70 mb-5">Free. Pro is optional.</p>
            <p className="text-xs font-semibold uppercase tracking-[0.06em] text-white/50 mb-3">Free, with no project limit</p>
            <ul className="space-y-2">
              {OURS.map((p) => <li key={p} className="text-sm text-white/80"><span style={{ color: ORANGE }}>✓</span> {p}</li>)}
            </ul>
          </section>
        </div>

        <section className="mb-16">
          <h2 className="text-2xl sm:text-3xl font-black uppercase mb-6" style={{ letterSpacing: '-0.03em' }}>Switch in {c.switchSteps.length} steps</h2>
          <ol className="space-y-4 max-w-2xl">
            {c.switchSteps.map((s, i) => (
              <li key={s} className="flex gap-4">
                <span className="font-mono text-sm font-bold shrink-0" style={{ color: ORANGE }}>{String(i + 1).padStart(2, '0')}</span>
                <span className="text-sm text-white/70 leading-relaxed">{s}</span>
              </li>
            ))}
          </ol>
        </section>

        <section className="mb-16">
          <h2 className="text-2xl sm:text-3xl font-black uppercase mb-6" style={{ letterSpacing: '-0.03em' }}>Questions</h2>
          <div className="space-y-6 max-w-2xl">
            {faq.map((f) => (
              <div key={f.q}>
                <h3 className="text-sm font-bold text-white mb-1">{f.q}</h3>
                <p className="text-sm text-white/55 leading-relaxed">{f.a}</p>
              </div>
            ))}
          </div>
        </section>

        <p className="text-xs text-white/35 mb-10">{c.name} prices and limits are from their own pricing page, checked {c.checked}. They change; check before you buy.</p>

        <div className="flex flex-wrap gap-3 text-xs">
          <span className="text-white/40">Other comparisons:</span>
          {others.map((o) => (
            <Link key={o.slug} href={`/compare/${o.slug}`} className="text-white/60 hover:text-white underline underline-offset-4">vs {o.name}</Link>
          ))}
        </div>
      </main>

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            '@context': 'https://schema.org',
            '@type': 'FAQPage',
            mainEntity: faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
          }),
        }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            '@context': 'https://schema.org',
            '@type': 'BreadcrumbList',
            itemListElement: [
              { '@type': 'ListItem', position: 1, name: 'Home', item: `${siteUrl()}/` },
              { '@type': 'ListItem', position: 2, name: 'Compare', item: `${siteUrl()}/compare` },
              { '@type': 'ListItem', position: 3, name: `vs ${c.name}`, item: `${siteUrl()}/compare/${c.slug}` },
            ],
          }),
        }}
      />
    </div>
  );
}

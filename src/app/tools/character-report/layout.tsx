import type { Metadata } from 'next';
import { siteUrl } from '@/lib/site-url';

export const metadata: Metadata = {
  title: 'Screenplay character report: who talks the most',
  description: 'See dialogue lines and words per character across your whole screenplay. Free, no account.',
  alternates: { canonical: '/tools/character-report' },
  openGraph: { title: 'Screenplay character report: who talks the most', description: 'See dialogue lines and words per character across your whole screenplay. Free, no account.', images: [`${siteUrl()}/api/og?title=${encodeURIComponent('Screenplay character report')}&subtitle=${encodeURIComponent('Free screenwriting tool')}`] },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}

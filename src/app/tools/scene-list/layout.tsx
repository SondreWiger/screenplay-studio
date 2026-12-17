import type { Metadata } from 'next';
import { siteUrl } from '@/lib/site-url';

export const metadata: Metadata = {
  title: 'Screenplay scene list generator',
  description: 'Pull every scene heading out of a script with word counts and page estimates. Free, no account.',
  alternates: { canonical: '/tools/scene-list' },
  openGraph: { title: 'Screenplay scene list generator', description: 'Pull every scene heading out of a script with word counts and page estimates. Free, no account.', images: [`${siteUrl()}/api/og?title=${encodeURIComponent('Screenplay scene list generator')}&subtitle=${encodeURIComponent('Free screenwriting tool')}`] },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}

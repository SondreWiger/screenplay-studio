import type { Metadata } from 'next';
import { siteUrl } from '@/lib/site-url';

export const metadata: Metadata = {
  title: 'Screenplay page count and runtime calculator',
  description: 'Upload a script and estimate its page count and screen time, one page a minute. Free, no account.',
  alternates: { canonical: '/tools/page-count' },
  openGraph: { title: 'Screenplay page count and runtime calculator', description: 'Upload a script and estimate its page count and screen time, one page a minute. Free, no account.', images: [`${siteUrl()}/api/og?title=${encodeURIComponent('Screenplay page count and runtime calculator')}&subtitle=${encodeURIComponent('Free screenwriting tool')}`] },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}

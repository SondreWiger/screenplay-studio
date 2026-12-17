import type { Metadata } from 'next';
import { siteUrl } from '@/lib/site-url';

export const metadata: Metadata = {
  title: 'FDX to Fountain converter: Final Draft to Fountain, free',
  description: 'Convert a Final Draft .fdx file to Fountain plain text in seconds. Free, runs in your browser, no account.',
  alternates: { canonical: '/tools/fdx-to-fountain' },
  openGraph: { title: 'FDX to Fountain converter: Final Draft to Fountain, free', description: 'Convert a Final Draft .fdx file to Fountain plain text in seconds. Free, runs in your browser, no account.', images: [`${siteUrl()}/api/og?title=${encodeURIComponent('FDX to Fountain converter')}&subtitle=${encodeURIComponent('Free screenwriting tool')}`] },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}

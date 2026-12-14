import type { Metadata } from 'next';
import { siteUrl } from '@/lib/site-url';

export const metadata: Metadata = {
  title: 'Fountain to FDX converter: open Fountain in Final Draft, free',
  description: 'Convert a Fountain screenplay into a Final Draft .fdx file. Free, runs in your browser, no account.',
  alternates: { canonical: '/tools/fountain-to-fdx' },
  openGraph: { title: 'Fountain to FDX converter: open Fountain in Final Draft, free', description: 'Convert a Fountain screenplay into a Final Draft .fdx file. Free, runs in your browser, no account.', images: [`${siteUrl()}/api/og?title=${encodeURIComponent('Fountain to FDX converter')}&subtitle=${encodeURIComponent('Free screenwriting tool')}`] },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}

import type { Metadata } from 'next';
import { siteUrl } from '@/lib/site-url';

export const metadata: Metadata = {
  title: 'PDF to Fountain converter for screenplays, free',
  description: 'Convert a screenplay PDF into Fountain plain text in your browser. Free, no sign-up.',
  alternates: { canonical: '/tools/pdf-to-fountain' },
  openGraph: { title: 'PDF to Fountain converter for screenplays, free', description: 'Convert a screenplay PDF into Fountain plain text in your browser. Free, no sign-up.', images: [`${siteUrl()}/api/og?title=${encodeURIComponent('PDF to Fountain converter for screenplays, free')}&subtitle=${encodeURIComponent('Free screenwriting tool')}`] },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}

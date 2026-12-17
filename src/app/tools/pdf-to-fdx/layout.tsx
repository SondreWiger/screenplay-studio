import type { Metadata } from 'next';
import { siteUrl } from '@/lib/site-url';

export const metadata: Metadata = {
  title: 'PDF to FDX converter: screenplay PDF to Final Draft, free',
  description: 'Turn a screenplay PDF into a Final Draft .fdx file in your browser. Free, no account, nothing uploaded to a server.',
  alternates: { canonical: '/tools/pdf-to-fdx' },
  openGraph: { title: 'PDF to FDX converter: screenplay PDF to Final Draft, free', description: 'Turn a screenplay PDF into a Final Draft .fdx file in your browser. Free, no account, nothing uploaded to a server.', images: [`${siteUrl()}/api/og?title=${encodeURIComponent('PDF to FDX converter')}&subtitle=${encodeURIComponent('Free screenwriting tool')}`] },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}

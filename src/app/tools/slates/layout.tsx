import type { Metadata } from 'next';
import { siteUrl } from '@/lib/site-url';

export const metadata: Metadata = {
  title: 'Free production slate generator for film shoots',
  description: 'Make printable slate cards with production, scene, take and roll details. Free, no account.',
  alternates: { canonical: '/tools/slates' },
  openGraph: { title: 'Free production slate generator for film shoots', description: 'Make printable slate cards with production, scene, take and roll details. Free, no account.', images: [`${siteUrl()}/api/og?title=${encodeURIComponent('Free production slate generator for film shoots')}&subtitle=${encodeURIComponent('Free screenwriting tool')}`] },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}

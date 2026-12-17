import type { Metadata } from 'next';
import { AppShell } from '@/components/shell/AppShell';

export const metadata: Metadata = {
  title: 'Free screenwriting tools: FDX, Fountain and PDF converters',
  description: 'Free browser tools for screenwriters: convert PDF, FDX and Fountain scripts, count pages, list scenes, and make slates. No account needed.',
  alternates: { canonical: '/tools' },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <AppShell>{children}</AppShell>;
}

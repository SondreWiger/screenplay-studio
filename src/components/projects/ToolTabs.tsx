'use client';

import Link from 'next/link';
import { cn } from '@/lib/utils';

export interface ToolTab { slug: string; label: string; href: string; active: boolean }

/** The tabs of a merged tool (4.0): Structure, Shoot Day, Reports… Each tab is the page that already existed. */
export function ToolTabs({ tabs, label }: { tabs: ToolTab[]; label: string }) {
  return (
    <nav aria-label={label} className="sticky top-0 z-20 flex gap-1 overflow-x-auto border-b border-surface-800 bg-surface-950/95 px-4 backdrop-blur md:px-6">
      {tabs.map((t) => (
        <Link
          key={t.slug}
          href={t.href}
          aria-current={t.active ? 'page' : undefined}
          className={cn(
            'whitespace-nowrap border-b-2 px-3 py-2.5 text-sm transition-colors',
            t.active ? 'border-[var(--accent,#f97316)] text-white' : 'border-transparent text-surface-400 hover:text-white',
          )}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

'use client';

import { LayoutGrid, Star } from 'lucide-react';

/**
 * Northem Suite entries for the account menu: hop to the studio's other apps,
 * already signed in through the Northem portal. Shown to people who signed in
 * with Northem (the callback sets nm_suite) when the portal address is set.
 * Only rendered inside the open menu, so reading the cookie here is client-side.
 */
const PORTAL = (process.env.NEXT_PUBLIC_NORTHEM_PORTAL_URL || '').replace(/\/$/, '');
const SITE = (process.env.NEXT_PUBLIC_NORTHEM_SITE_URL || 'https://northem.group').replace(/\/$/, '');

const APPS = [
  { id: 'philia', name: 'Philia · team chat', to: '/channels/@me' },
  { id: 'graphite', name: 'Graphite · wiki', to: '/w' },
  { id: 'cinderra', name: 'Cinderra · boards', to: '/boards' },
];

export function SuiteMenuItems() {
  if (!PORTAL || typeof document === 'undefined' || !/(?:^|;\s*)nm_suite=/.test(document.cookie)) return null;
  const item = 'flex items-center gap-2.5 px-4 py-2 text-sm text-surface-300 hover:bg-surface-800/60 hover:text-white';
  return (
    <div className="border-t border-surface-800 py-1">
      <p className="px-4 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-surface-500">Northem Suite</p>
      <a href={`${PORTAL}/`} className={item} role="menuitem"><LayoutGrid className="h-4 w-4 text-surface-500" /> Company portal</a>
      {APPS.map((a) => (
        <a key={a.id} href={`${PORTAL}/suite/open?app=${a.id}&to=${encodeURIComponent(a.to)}`} className={item} role="menuitem">
          <span className="h-4 w-4 text-center text-surface-500" aria-hidden>›</span> {a.name}
        </a>
      ))}
      <a href={`${SITE}/pro`} className={item} role="menuitem"><Star className="h-4 w-4 text-amber-400" /> Northem Pro</a>
    </div>
  );
}

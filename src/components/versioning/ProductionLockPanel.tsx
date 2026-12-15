'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button, Card, toast } from '@/components/ui';

interface PagesInfo {
  locked: boolean;
  pageCount: number;
  changedPages: string[];
  revision: { label: string; color: string } | null;
}

const SWATCH: Record<string, string> = {
  white: '#ffffff', blue: '#93c5fd', pink: '#f9a8d4', yellow: '#fde047', green: '#86efac',
  goldenrod: '#daa520', buff: '#f0dc82', salmon: '#fa8072', cherry: '#de3163',
};

/**
 * Rule 2 of 4.0: lock the script, then issue coloured pages and print only
 * what changed. Pages and labels come from the server pager.
 */
export function ProductionLockPanel({ scriptId, canManage }: { scriptId: string; canManage: boolean }) {
  const [info, setInfo] = useState<PagesInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [needsPro, setNeedsPro] = useState(false);
  const [confirmUnlock, setConfirmUnlock] = useState(false);

  const load = useCallback(async () => {
    const r = await fetch(`/api/scripts/${scriptId}/pages`);
    if (r.ok) setInfo(await r.json());
  }, [scriptId]);
  useEffect(() => { load(); }, [load]);

  const call = async (method: string, path: string, done: string) => {
    setBusy(true);
    try {
      const r = await fetch(`/api/scripts/${scriptId}/${path}`, { method });
      const body = await r.json().catch(() => ({}));
      if (r.status === 402) { setNeedsPro(true); return; }
      if (!r.ok) throw new Error(body.error || 'Failed');
      toast.success(done);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed');
    } finally {
      setBusy(false);
      setConfirmUnlock(false);
    }
  };

  if (!info) return null;
  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-white">{info.locked ? 'Production lock' : 'Writing draft'}</h2>
          <p className="mt-1 text-sm text-surface-400">
            {info.locked
              ? `${info.pageCount} pages. Scene numbers and pages are frozen; changes go into the next colour.`
              : `${info.pageCount} pages. Lock when production starts: scene numbers and page breaks freeze, and changes come out as coloured pages.`}
          </p>
          {info.locked && info.revision && (
            <p className="mt-2 flex items-center gap-2 text-sm text-surface-300">
              <span className="inline-block h-3 w-3 rounded-sm border border-surface-600" style={{ background: SWATCH[info.revision.color] }} />
              Next: {info.revision.label} pages
              {info.changedPages.length ? ` · changed: ${info.changedPages.join(', ')}` : ' · nothing changed yet'}
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <a href={`/api/scripts/${scriptId}/pages/pdf`} target="_blank" rel="noreferrer"><Button variant="secondary">Script PDF</Button></a>
          {info.locked && info.changedPages.length > 0 && (
            <a href={`/api/scripts/${scriptId}/pages/pdf?changed=1`} target="_blank" rel="noreferrer"><Button variant="secondary">Changed pages PDF</Button></a>
          )}
          {canManage && !info.locked && (
            <Button loading={busy} onClick={() => call('POST', 'lock', 'Script locked')}>Lock script</Button>
          )}
          {canManage && info.locked && info.changedPages.length > 0 && info.revision && (
            <Button loading={busy} onClick={() => call('POST', 'revisions', `${info.revision!.label} pages issued`)}>Issue {info.revision.label} pages</Button>
          )}
          {canManage && info.locked && (confirmUnlock ? (
            <>
              <Button variant="danger" loading={busy} onClick={() => call('DELETE', 'lock', 'Back to a writing draft')}>Unlock: renumber scenes and pages</Button>
              <Button variant="ghost" onClick={() => setConfirmUnlock(false)}>Keep locked</Button>
            </>
          ) : (
            <Button variant="ghost" onClick={() => setConfirmUnlock(true)}>Unlock</Button>
          ))}
        </div>
      </div>
      {needsPro && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-surface-800 pt-4">
          <p className="text-sm text-surface-300">
            Locking and coloured revisions are part of Pro, the production layer. Writing stays free on every device.
          </p>
          <a href="/pro"><Button>See Pro</Button></a>
        </div>
      )}
    </Card>
  );
}

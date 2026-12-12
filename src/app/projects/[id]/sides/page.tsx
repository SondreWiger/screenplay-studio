'use client';

import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { useProjectStore, useAuthStore, useScriptStore } from '@/lib/stores';
import { Card, Button, Input, LoadingSpinner, toast } from '@/components/ui';
import { PageTitle } from '@/components/projects/PageTitle';

// Sides: the pages a shoot day needs, other scenes struck through, sent to
// everyone on the project. The apps list them under "Today"; the PDF is
// printed from the script as it stands, so it always carries current pages.

interface Day { id: string; day_number: number; shoot_date: string | null; title: string | null; scenes: string[] }
interface Issue {
  id: string; label: string; shoot_date: string | null; scene_numbers: string[]; page_labels: string[];
  revision_set: number | null; notes: string | null; created_at: string;
}

const fmtDate = (d: string | null) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }) : 'Date TBC');

export default function SidesPage({ params }: { params: { id: string } }) {
  const { user } = useAuthStore();
  const { currentProject, members } = useProjectStore();
  const { scripts, currentScript, fetchScripts } = useScriptStore();
  const role = members.find((m) => m.user_id === user?.id)?.role || (currentProject?.created_by === user?.id ? 'owner' : 'viewer');
  const canSend = role === 'owner' || role === 'admin';
  const script = currentScript ?? scripts?.[0] ?? null;

  const [days, setDays] = useState<Day[]>([]);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [loading, setLoading] = useState(true);
  const [scenes, setScenes] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => { if (!scripts || scripts.length === 0) fetchScripts(params.id); }, [params.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const load = useCallback(async () => {
    const supabase = createClient();
    const [{ data: d }, { data: s }, { data: i }] = await Promise.all([
      supabase.from('shoot_days').select('id, day_number, shoot_date, title').eq('project_id', params.id).order('day_number'),
      supabase.from('shoot_day_scenes').select('shoot_day_id, scene_number, scene_heading').eq('project_id', params.id).order('sort_order'),
      supabase.from('sides_issues').select('id, label, shoot_date, scene_numbers, page_labels, revision_set, notes, created_at')
        .eq('project_id', params.id).order('created_at', { ascending: false }).limit(50),
    ]);
    setDays((d ?? []).map((day) => ({
      ...day,
      scenes: (s ?? []).filter((r) => r.shoot_day_id === day.id).map((r) => r.scene_number || r.scene_heading),
    })) as Day[]);
    setIssues((i ?? []) as Issue[]);
    setLoading(false);
  }, [params.id]);

  useEffect(() => { load(); }, [load]);

  const preview = (query: string) => {
    if (!script) return toast('Write a script first', 'error');
    window.open(`/api/scripts/${script.id}/sides?${query}`, '_blank', 'noopener');
  };

  const send = async (key: string, body: Record<string, unknown>) => {
    if (!script) return;
    setBusy(key);
    try {
      const res = await fetch(`/api/scripts/${script.id}/sides`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not send sides');
      toast.success(json.missing?.length ? `Sent. ${json.missing.length} scene(s) had no pages.` : 'Sides sent to the crew');
      load();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not send sides', 'error');
    } finally {
      setBusy(null);
    }
  };

  const remove = async (id: string) => {
    const { error } = await createClient().from('sides_issues').delete().eq('id', id);
    if (error) toast(error.message, 'error'); else setIssues((x) => x.filter((i) => i.id !== id));
  };

  const sceneList = scenes.split(/[\s,]+/).filter(Boolean);

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6">
      <div className="space-y-1">
        <PageTitle><h1 className="text-2xl font-semibold text-white">Sides</h1></PageTitle>
        <p className="text-sm text-surface-400">
          The pages a day needs, other scenes struck through. Sent sides show up on everyone&apos;s phone and always print from the current script.
          {!canSend && ' Only the project owner or an admin can send them.'}
        </p>
      </div>

      {loading ? <LoadingSpinner /> : (
        <>
          <Card className="p-0">
            <div className="border-b border-surface-800 px-4 py-3 text-xs font-medium uppercase tracking-wide text-surface-400">Shoot days</div>
            {days.length === 0 && <p className="px-4 py-6 text-sm text-surface-400">No shoot days yet. Plan them in Day Pack, then send their sides from here.</p>}
            {days.map((d) => (
              <div key={d.id} className="flex flex-wrap items-center gap-3 border-b border-surface-800/60 px-4 py-3 last:border-0">
                <div className="w-14 font-mono text-sm text-surface-300">Day {d.day_number}</div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm text-white">{d.title || fmtDate(d.shoot_date)}</div>
                  <div className="truncate text-xs text-surface-400">{d.title ? `${fmtDate(d.shoot_date)} · ` : ''}{d.scenes.length ? `Sc. ${d.scenes.join(', ')}` : 'No scenes'}</div>
                </div>
                <Button size="sm" variant="ghost" disabled={!d.scenes.length} onClick={() => preview(`day=${d.id}`)}>Preview</Button>
                {canSend && (
                  <Button size="sm" disabled={!d.scenes.length || busy !== null} onClick={() => send(d.id, { shoot_day_id: d.id })}>
                    {busy === d.id ? 'Sending…' : 'Send to crew'}
                  </Button>
                )}
              </div>
            ))}
          </Card>

          <Card className="space-y-3 p-4">
            <div className="text-xs font-medium uppercase tracking-wide text-surface-400">Any scenes</div>
            <div className="flex flex-wrap gap-2">
              <Input className="min-w-[12rem] flex-1 font-mono" placeholder="Scene numbers, e.g. 12, 14A, 15" value={scenes} onChange={(e) => setScenes(e.target.value)} />
              <Button variant="ghost" disabled={!sceneList.length} onClick={() => preview(`scenes=${encodeURIComponent(sceneList.join(','))}`)}>Preview</Button>
              {canSend && (
                <Button disabled={!sceneList.length || busy !== null} onClick={() => send('scenes', { scenes: sceneList })}>
                  {busy === 'scenes' ? 'Sending…' : 'Send to crew'}
                </Button>
              )}
            </div>
          </Card>

          <Card className="p-0">
            <div className="border-b border-surface-800 px-4 py-3 text-xs font-medium uppercase tracking-wide text-surface-400">Sent</div>
            {issues.length === 0 && <p className="px-4 py-6 text-sm text-surface-400">Nothing sent yet.</p>}
            {issues.map((i) => (
              <div key={i.id} className="flex flex-wrap items-center gap-3 border-b border-surface-800/60 px-4 py-3 last:border-0">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm text-white">{i.label}</div>
                  <div className="truncate text-xs text-surface-400">
                    {fmtDate(i.shoot_date)} · Sc. {i.scene_numbers.join(', ') || '–'} · pp. {i.page_labels.join(', ')} · sent {new Date(i.created_at).toLocaleString()}
                  </div>
                </div>
                <a className="text-sm text-brand-400 hover:underline" href={`/api/sides/${i.id}`} target="_blank" rel="noopener noreferrer">Open PDF</a>
                {canSend && <Button size="sm" variant="ghost" onClick={() => remove(i.id)}>Remove</Button>}
              </div>
            ))}
          </Card>
        </>
      )}
    </div>
  );
}

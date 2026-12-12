import { NextRequest, NextResponse } from 'next/server';
import { supabaseForRequest } from '@/lib/supabase/request-client';
import { printableSides, scheduleScenes, shootDayScenes, PagesError } from '@/lib/pager/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function signedIn(req: NextRequest, id: string) {
  if (!UUID.test(id)) throw new PagesError('Bad script id', 400);
  const { supabase } = supabaseForRequest(req);
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new PagesError('Sign in first', 401);
  return supabase;
}

/** Scenes from ?scenes=12,12A or heading ids, plus a Day Pack shoot day or a calendar shooting event. */
async function scenesFor(supabase: ReturnType<typeof supabaseForRequest>['supabase'], scriptId: string, scenes: string[], dayId: string | null, scheduleId: string | null = null) {
  if (!dayId && !scheduleId) return { scenes, date: null as string | null, label: null as string | null };
  if (!UUID.test(dayId ?? scheduleId ?? '')) throw new PagesError('Bad shoot day id', 400);
  const day = dayId ? await shootDayScenes(supabase, dayId) : await scheduleScenes(supabase, scheduleId!);
  const { data: script } = await supabase.from('scripts').select('project_id').eq('id', scriptId).maybeSingle();
  if (!script || script.project_id !== day.projectId) throw new PagesError('That shoot day belongs to another project', 400);
  return { scenes: [...scenes, ...day.scenes], date: day.date, label: day.title };
}

function fail(e: unknown) {
  return NextResponse.json({ error: e instanceof Error ? e.message : 'Failed' }, { status: e instanceof PagesError ? e.status : 500 });
}

const fileName = (t: string) => `${t.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'sides'}.pdf`;

/**
 * GET /api/scripts/:id/sides?scenes=12,14A[&day=<shoot day id>][&schedule=<calendar event id>]
 * A preview PDF of the sides, for anyone who can read the script.
 */
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const supabase = await signedIn(req, params.id);
    const q = req.nextUrl.searchParams;
    const want = await scenesFor(supabase, params.id, (q.get('scenes') ?? '').split(',').slice(0, 200), q.get('day'), q.get('schedule'));
    const banner = want.label ? `Sides - ${want.label}` : undefined;
    const r = await printableSides(supabase, params.id, want.scenes, banner);
    return new NextResponse(Buffer.from(r.pdf), {
      headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${fileName(r.title)}"`, 'X-Sides-Pages': r.pageLabels.join(',') },
    });
  } catch (e) {
    return fail(e);
  }
}

/**
 * POST /api/scripts/:id/sides  { scenes?: string[], shoot_day_id?: string, label?: string, shoot_date?: 'YYYY-MM-DD', notes?: string }
 * Sends sides to everyone on the project: they appear in the apps and on the
 * schedule. Owner or admin, and Pro.
 */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const supabase = await signedIn(req, params.id);
    const body = await req.json().catch(() => ({}));
    const scenes = Array.isArray(body.scenes) ? body.scenes.filter((s: unknown) => typeof s === 'string').slice(0, 200) : [];
    const dayId = typeof body.shoot_day_id === 'string' ? body.shoot_day_id : null;
    const want = await scenesFor(supabase, params.id, scenes, dayId);
    const r = await printableSides(supabase, params.id, want.scenes);
    const date = typeof body.shoot_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.shoot_date) ? body.shoot_date : want.date;
    const label = (typeof body.label === 'string' && body.label.trim()) || want.label || `Sc. ${r.sceneNumbers.join(', ')}`;
    const { data, error } = await supabase.rpc('issue_sides', {
      p_script_id: params.id, p_label: label.slice(0, 120), p_scene_element_ids: r.sceneIds, p_scene_numbers: r.sceneNumbers,
      p_page_labels: r.pageLabels, p_shoot_date: date, p_shoot_day_id: dayId, p_revision_set: r.revisionSet,
      p_notes: typeof body.notes === 'string' ? body.notes.slice(0, 2000) : null,
    });
    if (error) {
      if (/pro_required/.test(error.message)) throw new PagesError('Sending sides to the crew is part of Pro', 402);
      if (error.code === '42501') throw new PagesError('Only the project owner or an admin can send sides', 403);
      throw new PagesError(error.message, 400);
    }
    return NextResponse.json({ sides: data, missing: r.missing });
  } catch (e) {
    return fail(e);
  }
}

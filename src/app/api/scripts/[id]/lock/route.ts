import { NextRequest, NextResponse } from 'next/server';
import { supabaseForRequest } from '@/lib/supabase/request-client';
import { lockScript, PagesError } from '@/lib/pager/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST /api/scripts/:id/lock: freeze scene numbers and pages (Pro, owner or admin). DELETE unlocks. */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const { supabase } = supabaseForRequest(req);
    const { data } = await supabase.auth.getUser();
    if (!data.user) return NextResponse.json({ error: 'Sign in first' }, { status: 401 });
    return NextResponse.json(await lockScript(supabase, params.id));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Failed' }, { status: e instanceof PagesError ? e.status : 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const { supabase } = supabaseForRequest(req);
  const { data } = await supabase.auth.getUser();
  if (!data.user) return NextResponse.json({ error: 'Sign in first' }, { status: 401 });
  const { error } = await supabase.rpc('unlock_script', { p_script_id: params.id });
  if (error) return NextResponse.json({ error: 'Only the project owner or an admin can unlock' }, { status: 403 });
  return NextResponse.json({ ok: true });
}

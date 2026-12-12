import { NextRequest, NextResponse } from 'next/server';
import { supabaseForRequest } from '@/lib/supabase/request-client';
import { issueRevision, PagesError } from '@/lib/pager/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST /api/scripts/:id/revisions { notes? }: issue the open colour (Blue, Pink…) for the changed pages. */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const { supabase } = supabaseForRequest(req);
    const { data } = await supabase.auth.getUser();
    if (!data.user) return NextResponse.json({ error: 'Sign in first' }, { status: 401 });
    const body = await req.json().catch(() => ({}));
    const notes = typeof body?.notes === 'string' ? body.notes.slice(0, 2000) : null;
    return NextResponse.json(await issueRevision(supabase, params.id, notes));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Failed' }, { status: e instanceof PagesError ? e.status : 500 });
  }
}

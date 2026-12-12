import { NextRequest, NextResponse } from 'next/server';
import { supabaseForRequest } from '@/lib/supabase/request-client';
import { scriptPages, PagesError } from '@/lib/pager/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/scripts/:id/pages: page labels (34A, 12-13), eighths and changed pages from the one pager. */
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const { supabase } = supabaseForRequest(req);
    const { data } = await supabase.auth.getUser();
    if (!data.user) return NextResponse.json({ error: 'Sign in first' }, { status: 401 });
    return NextResponse.json(await scriptPages(supabase, params.id));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Failed' }, { status: e instanceof PagesError ? e.status : 500 });
  }
}

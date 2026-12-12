import { NextRequest, NextResponse } from 'next/server';
import { supabaseForRequest } from '@/lib/supabase/request-client';
import { printableSides, PagesError } from '@/lib/pager/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * GET /api/sides/:id  The PDF of sent sides, printed from the script as it is
 * now (current pages and revision colour). What the phones open.
 */
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    if (!UUID.test(params.id)) throw new PagesError('Bad id', 400);
    const { supabase } = supabaseForRequest(req);
    const { data: user } = await supabase.auth.getUser();
    if (!user.user) throw new PagesError('Sign in first', 401);
    const { data: issue } = await supabase.from('sides_issues')
      .select('script_id, label, shoot_date, scene_element_ids').eq('id', params.id).maybeSingle();
    if (!issue) throw new PagesError('Sides not found', 404);
    const date = issue.shoot_date ? new Date(`${issue.shoot_date}T12:00:00Z`).toUTCString().slice(0, 11).replace(',', '') : '';
    const r = await printableSides(supabase, issue.script_id, issue.scene_element_ids as string[], `Sides - ${issue.label}${date ? ` - ${date}` : ''}`);
    const name = `${r.title.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'sides'}.pdf`;
    return new NextResponse(Buffer.from(r.pdf), {
      headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${name}"`, 'Cache-Control': 'private, no-store' },
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Failed' }, { status: e instanceof PagesError ? e.status : 500 });
  }
}

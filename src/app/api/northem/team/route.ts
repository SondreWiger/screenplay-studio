import { NextResponse, type NextRequest } from 'next/server';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { verifyTeamSignature } from '@/lib/northem-suite';
import { TeamError, handleTeam, parseTeamRequest } from '@/lib/northem-team';

export const dynamic = 'force-dynamic';

/**
 * POST /api/northem/team
 *
 * The Northem portal keeping a company's team here in step with its own
 * (status, link an existing company, sync people and roles). Server to
 * server only, signed with the suite secret. See lib/northem-team.ts.
 */
export async function POST(request: NextRequest) {
  const raw = await request.text();
  if (!verifyTeamSignature(raw, request.headers.get('x-northem-signature'))) {
    return NextResponse.json({ error: 'Bad signature' }, { status: 401 });
  }
  try {
    const req = parseTeamRequest(JSON.parse(raw));
    const result = await handleTeam(createAdminSupabaseClient(), req, new URL(request.url).origin);
    return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    if (err instanceof TeamError) return NextResponse.json({ error: err.message }, { status: err.status });
    if (err instanceof SyntaxError) return NextResponse.json({ error: 'Bad JSON' }, { status: 400 });
    console.error('[northem-team] failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Team sync failed' }, { status: 500 });
  }
}

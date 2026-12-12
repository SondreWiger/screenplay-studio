import { NextRequest, NextResponse } from 'next/server';
import { supabaseForRequest } from '@/lib/supabase/request-client';
import { pushOps, pullOps, SyncError } from '@/lib/sync/server';
import { checkRateLimit, rateLimitKey } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function auth(req: NextRequest, id: string) {
  if (!UUID.test(id)) throw new SyncError('Bad script id', 400);
  const { supabase } = supabaseForRequest(req);
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new SyncError('Sign in first', 401);
  return { supabase, userId: data.user.id };
}

function fail(e: unknown) {
  const status = e instanceof SyncError ? e.status : 500;
  return NextResponse.json({ error: e instanceof Error ? e.message : 'Sync failed' }, { status });
}

/**
 * GET /api/sync/scripts/:id?since=N
 * Log rows after N. With since=0 (a new device), the whole script as a snapshot.
 */
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const { supabase } = await auth(req, params.id);
    const since = Math.max(0, Number(req.nextUrl.searchParams.get('since') || 0) || 0);
    return NextResponse.json(await pullOps(supabase, params.id, since));
  } catch (e) {
    return fail(e);
  }
}

/**
 * POST /api/sync/scripts/:id   { client_id, ops: ScriptOp[], since? }
 * Applies the ops in order and answers with each op's result, plus every log
 * row after `since` so the device catches up in the same round trip.
 */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const { supabase, userId } = await auth(req, params.id);
    const rate = checkRateLimit(rateLimitKey('', '/api/sync/scripts', userId), 120, 60_000);
    if (!rate.allowed) throw new SyncError('Too many sync requests', 429);
    const body = await req.json().catch(() => null);
    if (!body || typeof body.client_id !== 'string' || !body.client_id) throw new SyncError('client_id missing', 400);
    const pushed = await pushOps(supabase, params.id, userId, body.client_id.slice(0, 100), body.ops);
    // Answer with the stored log, not the engine's copy: the database stamps
    // revision marks on locked scripts.
    const since = Math.max(0, Number(body.since) || 0);
    const pulled = await pullOps(supabase, params.id, since, false);
    return NextResponse.json({ head: pushed.head, results: pushed.results, ops: pulled.ops, more: pulled.more });
  } catch (e) {
    return fail(e);
  }
}

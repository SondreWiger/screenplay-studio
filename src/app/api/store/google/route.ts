import { NextRequest, NextResponse } from 'next/server';
import { supabaseForRequest } from '@/lib/supabase/request-client';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { StoreVerifyError } from '@/lib/store/apple';
import { getPlaySubscription, playGrant, acknowledgePlay } from '@/lib/store/google';
import { applyGrant, PurchaseOwnedError } from '@/lib/store/grant';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/store/google { purchaseToken }
 * The Android app sends the purchase token after a purchase or restore. We ask
 * Google what it is, set Pro, and acknowledge it (or Google refunds it in 3 days).
 */
export async function POST(req: NextRequest) {
  const { supabase } = supabaseForRequest(req);
  const { data } = await supabase.auth.getUser();
  if (!data.user) return NextResponse.json({ error: 'Sign in first' }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const token = typeof body?.purchaseToken === 'string' ? body.purchaseToken.trim() : '';
  if (!token || token.length > 4096) return NextResponse.json({ error: 'Missing purchase token' }, { status: 400 });
  try {
    const grant = playGrant(token, await getPlaySubscription(token));
    if (grant.accountId && grant.accountId !== data.user.id) {
      return NextResponse.json({ error: 'This purchase was made while signed in to another account' }, { status: 403 });
    }
    const res = await applyGrant(createAdminSupabaseClient(), data.user.id, 'google_play', grant);
    if (grant.needsAck && grant.active) await acknowledgePlay(grant.product, token);
    return NextResponse.json({ pro: res.pro, until: res.period_end, active: grant.active });
  } catch (e) {
    if (e instanceof StoreVerifyError) return NextResponse.json({ error: e.message }, { status: 400 });
    if (e instanceof PurchaseOwnedError) return NextResponse.json({ error: e.message }, { status: 403 });
    return NextResponse.json({ error: 'Could not check the purchase. Try Restore in a moment.' }, { status: 500 });
  }
}

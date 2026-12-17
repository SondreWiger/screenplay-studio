import { NextRequest, NextResponse } from 'next/server';
import { supabaseForRequest } from '@/lib/supabase/request-client';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { verifyAppleJws, appleGrant, StoreVerifyError, type AppleTransaction } from '@/lib/store/apple';
import { applyGrant, PurchaseOwnedError } from '@/lib/store/grant';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/store/apple { signedTransaction }
 * The iPhone/iPad app sends each StoreKit 2 transaction (jwsRepresentation) here
 * after a purchase or a restore. We verify Apple's signature and set Pro.
 */
export async function POST(req: NextRequest) {
  const { supabase } = supabaseForRequest(req);
  const { data } = await supabase.auth.getUser();
  if (!data.user) return NextResponse.json({ error: 'Sign in first' }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  try {
    const grant = appleGrant(verifyAppleJws<AppleTransaction>(body?.signedTransaction));
    if (grant.accountId && grant.accountId !== data.user.id) {
      return NextResponse.json({ error: 'This purchase was made while signed in to another account' }, { status: 403 });
    }
    const res = await applyGrant(createAdminSupabaseClient(), data.user.id, 'app_store', grant);
    return NextResponse.json({ pro: res.pro, until: res.period_end, active: grant.active });
  } catch (e) {
    if (e instanceof StoreVerifyError) return NextResponse.json({ error: e.message }, { status: 400 });
    if (e instanceof PurchaseOwnedError) return NextResponse.json({ error: e.message }, { status: 403 });
    return NextResponse.json({ error: 'Could not check the purchase. Try Restore in a moment.' }, { status: 500 });
  }
}

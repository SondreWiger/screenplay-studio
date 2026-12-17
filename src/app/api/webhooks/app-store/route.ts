import { NextRequest, NextResponse } from 'next/server';
import logger from '@/lib/logger';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import {
  verifyAppleJws, appleGrant, appleBundleId, StoreVerifyError, type AppleNotification, type AppleTransaction,
} from '@/lib/store/apple';
import { applyGrant, purchaseOwner, alreadyHandled, markHandled } from '@/lib/store/grant';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * App Store Server Notifications V2. Set this URL in App Store Connect
 * (production and sandbox). Renewals, refunds, revocations and expiries all
 * carry the transaction's current state, so each one is applied the same way.
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  let n: AppleNotification;
  try {
    n = verifyAppleJws<AppleNotification>(body?.signedPayload);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Bad payload' }, { status: 400 });
  }
  if (n.data?.bundleId && n.data.bundleId !== appleBundleId()) return NextResponse.json({ ignored: 'other app' });
  const admin = createAdminSupabaseClient();
  if (await alreadyHandled(admin, n.notificationUUID)) return NextResponse.json({ ok: true, duplicate: true });

  const signed = n.data?.signedTransactionInfo;
  if (signed) {
    try {
      const grant = appleGrant(verifyAppleJws<AppleTransaction>(signed));
      const owner = grant.accountId ?? (await purchaseOwner(admin, 'app_store', grant.transaction));
      if (owner) await applyGrant(admin, owner, 'app_store', grant);
      else logger.warn('[store]', `App Store ${n.notificationType} for a purchase we have not seen`);
    } catch (e) {
      if (!(e instanceof StoreVerifyError)) {
        logger.error('[store]', 'App Store notification failed:', e);
        return NextResponse.json({ error: 'Try again' }, { status: 500 }); // Apple retries
      }
    }
  }
  await markHandled(admin, n.notificationUUID, 'app_store', [n.notificationType, n.subtype].filter(Boolean).join(':'));
  return NextResponse.json({ ok: true });
}

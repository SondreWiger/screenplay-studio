import { NextRequest, NextResponse } from 'next/server';
import logger from '@/lib/logger';
import { safeEqual } from '@/lib/secure-compare';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { StoreVerifyError } from '@/lib/store/apple';
import { getPlaySubscription, playGrant, playPackage, acknowledgePlay } from '@/lib/store/google';
import { applyGrant, purchaseOwner, alreadyHandled, markHandled } from '@/lib/store/grant';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Google Play real-time developer notifications, pushed by Pub/Sub to
 * /api/webhooks/google-play?token=$GOOGLE_PLAY_RTDN_TOKEN. The message only
 * names a purchase token; the state always comes from asking Google, so a
 * forged message can't grant anything. The token just keeps out noise.
 */
export async function POST(req: NextRequest) {
  if (!safeEqual(req.nextUrl.searchParams.get('token'), process.env.GOOGLE_PLAY_RTDN_TOKEN)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const body = await req.json().catch(() => ({}));
  const messageId: string | undefined = body?.message?.messageId ?? body?.message?.message_id;
  let note: { packageName?: string; subscriptionNotification?: { purchaseToken?: string; notificationType?: number } };
  try {
    note = JSON.parse(Buffer.from(body?.message?.data ?? '', 'base64').toString('utf8'));
  } catch {
    return NextResponse.json({ ignored: 'unreadable' }); // 2xx so Pub/Sub stops retrying
  }
  const token = note.subscriptionNotification?.purchaseToken;
  if (!token || note.packageName !== playPackage()) return NextResponse.json({ ignored: true });

  const admin = createAdminSupabaseClient();
  const id = `gp:${messageId ?? token}`;
  if (messageId && (await alreadyHandled(admin, id))) return NextResponse.json({ ok: true, duplicate: true });
  try {
    const grant = playGrant(token, await getPlaySubscription(token));
    const owner = grant.accountId ?? (await purchaseOwner(admin, 'google_play', token));
    if (owner) {
      await applyGrant(admin, owner, 'google_play', grant);
      if (grant.needsAck && grant.active) await acknowledgePlay(grant.product, token);
    } else logger.warn('[store]', 'Google Play notification for a purchase we have not seen');
  } catch (e) {
    if (!(e instanceof StoreVerifyError)) {
      logger.error('[store]', 'Google Play notification failed:', e);
      return NextResponse.json({ error: 'Try again' }, { status: 500 });
    }
  }
  if (messageId) await markHandled(admin, id, 'google_play', String(note.subscriptionNotification?.notificationType ?? ''));
  return NextResponse.json({ ok: true });
}

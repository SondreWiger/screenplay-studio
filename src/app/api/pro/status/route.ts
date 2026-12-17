import { NextRequest, NextResponse } from 'next/server';
import { supabaseForRequest } from '@/lib/supabase/request-client';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { playPackage } from '@/lib/store/google';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SITE = process.env.NEXT_PUBLIC_SITE_URL?.startsWith('https://') ? process.env.NEXT_PUBLIC_SITE_URL : 'https://screenplaystudio.fun';

/**
 * GET /api/pro/status: one answer for every device. Pro bought on the web, in
 * the App Store or on Google Play is the same Pro; the apps ask here instead of
 * trusting their own store, and send people to where they bought it to manage it.
 */
export async function GET(req: NextRequest) {
  const { supabase } = supabaseForRequest(req);
  const { data } = await supabase.auth.getUser();
  if (!data.user) return NextResponse.json({ error: 'Sign in first' }, { status: 401 });
  const admin = createAdminSupabaseClient();
  const [{ data: profile }, { data: subs }] = await Promise.all([
    admin.from('profiles').select('is_pro, pro_since').eq('id', data.user.id).maybeSingle(),
    admin.from('subscriptions').select('payment_method, current_period_end, cancel_at_period_end, store_product_id')
      .eq('user_id', data.user.id).eq('status', 'active').gt('current_period_end', new Date().toISOString())
      .order('current_period_end', { ascending: false }).limit(1),
  ]);
  const sub = subs?.[0];
  const source = (sub?.payment_method as string | undefined) ?? (profile?.is_pro ? 'grant' : null);
  const manageUrl = source === 'app_store' ? 'https://apps.apple.com/account/subscriptions'
    : source === 'google_play' ? `https://play.google.com/store/account/subscriptions?package=${playPackage()}${sub?.store_product_id ? `&sku=${sub.store_product_id}` : ''}`
    : `${SITE}/pro`;
  return NextResponse.json({
    pro: !!profile?.is_pro,
    since: profile?.pro_since ?? null,
    until: sub?.current_period_end ?? null,
    renews: sub ? !sub.cancel_at_period_end : null,
    source,
    manageUrl,
  });
}

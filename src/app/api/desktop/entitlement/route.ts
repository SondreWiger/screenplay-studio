import { NextRequest, NextResponse } from 'next/server';
import { supabaseForRequest } from '@/lib/supabase/request-client';
import { ENTITLEMENT_TTL_S, entitlementKey, signEntitlement, type EntitlementProduct } from '@/lib/entitlement';
import { BUNDLED } from '@/lib/bundle';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/desktop/entitlement
 * Signed in by cookie or `Authorization: Bearer <supabase access token>`.
 * Answers `{ pro: false }` or `{ pro: true, token, exp }`. The desktop apps keep
 * the token and check it offline (desktop/crates/licence).
 */
export async function GET(req: NextRequest) {
  const key = entitlementKey();
  if (!key) return NextResponse.json({ error: 'Desktop Pro is not configured on this server' }, { status: 503 });
  const { supabase } = supabaseForRequest(req);
  const { data } = await supabase.auth.getUser();
  if (!data.user) return NextResponse.json({ error: 'Sign in first' }, { status: 401 });
  const { data: profile } = await supabase.from('profiles').select('*').eq('id', data.user.id).maybeSingle();
  const row = (profile ?? {}) as Record<string, unknown>;
  if (!row.is_pro) return NextResponse.json({ pro: false });
  const now = Math.floor(Date.now() / 1000);
  // A Screenplay Studio subscription also covers the bundled apps (lib/bundle.ts).
  const products: EntitlementProduct[] = ['sps', ...(BUNDLED as EntitlementProduct[])];
  const ent = { v: 1 as const, kid: key.kid, sub: data.user.id, products, iat: now, exp: now + ENTITLEMENT_TTL_S, lifetime: row.pro_lifetime === true };
  return NextResponse.json({ pro: true, token: signEntitlement(ent, key.seed), exp: ent.exp }, { headers: { 'Cache-Control': 'no-store' } });
}

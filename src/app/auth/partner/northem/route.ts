import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { portalUrl, suiteConfigured } from '@/lib/northem-suite';

export const dynamic = 'force-dynamic';

/**
 * GET /auth/partner/northem?next=/dashboard
 *
 * "Continue with Northem", step one: send the browser to the Northem portal
 * with a fresh state, remembered in a short-lived httpOnly cookie. See
 * src/lib/northem-suite.ts.
 */
export function GET(request: Request) {
  const { origin, searchParams } = new URL(request.url);
  if (!suiteConfigured()) return NextResponse.redirect(`${origin}/auth/login?error=${encodeURIComponent('Signing in with Northem is not available right now.')}`);
  const requested = searchParams.get('next') || '/dashboard';
  const next = /^\/(?!\/)[^@\\]*$/.test(requested) ? requested : '/dashboard';
  const state = crypto.randomBytes(24).toString('base64url');
  const target = new URL(`${portalUrl()}/oauth/sps`);
  target.searchParams.set('state', state);
  target.searchParams.set('redirect_uri', `${origin}/auth/partner/northem/callback`);
  const res = NextResponse.redirect(target.toString());
  res.cookies.set('partner_state_northem', JSON.stringify({ state, next }), {
    httpOnly: true, secure: origin.startsWith('https://'), sameSite: 'lax', path: '/auth/partner/northem', maxAge: 10 * 60,
  });
  return res;
}

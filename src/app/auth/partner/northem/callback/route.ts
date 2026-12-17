import { NextResponse, type NextRequest } from 'next/server';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { ensureAccount, mintSignInToken, syncCompany, verifyAssertion } from '@/lib/northem-suite';

export const dynamic = 'force-dynamic';

/**
 * GET /auth/partner/northem/callback?state=…&assertion=…
 *
 * "Continue with Northem", step two: check the portal's signed assertion
 * against this browser's state, link the account, keep the studio's company
 * and the person's role in it in step with the portal, then sign in here.
 */
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const origin = url.origin;
  const fail = (message: string) => {
    const res = NextResponse.redirect(`${origin}/auth/login?error=${encodeURIComponent(message)}`);
    res.cookies.delete({ name: 'partner_state_northem', path: '/auth/partner/northem' });
    return res;
  };

  let saved: { state?: string; next?: string } | null = null;
  try { saved = JSON.parse(request.cookies.get('partner_state_northem')?.value || 'null'); } catch { saved = null; }
  const state = url.searchParams.get('state');
  if (!saved?.state || !state || saved.state !== state) return fail('Signing in with Northem did not complete. Try again.');
  if (url.searchParams.get('error') === 'app_disabled') return fail('Your company has turned Screenplay Studio off. Ask an admin on the Northem portal.');
  if (url.searchParams.get('error')) return fail('You cancelled signing in with Northem.');

  const payload = verifyAssertion(url.searchParams.get('assertion'));
  if (!payload || payload.state !== state) return fail('Signing in with Northem did not complete. Try again.');

  const admin = createAdminSupabaseClient();
  let account: { userId: string; email: string };
  try {
    account = await ensureAccount(admin, {
      externalId: payload.sub, name: payload.name, email: payload.email, emailVerified: payload.email_verified, avatarUrl: payload.avatar_url, kind: 'person',
    });
  } catch (err) {
    console.error('[northem-suite] sign-in failed:', err instanceof Error ? err.message : err);
    return fail('Signing in with Northem did not complete. Try again.');
  }

  // Keeping the company in step and signing in don't depend on each other:
  // run them side by side so opening the studio from the portal waits for
  // the slower of the two, not both. syncCompany never throws.
  const supabase = createServerSupabaseClient();
  const signIn = async () => {
    const tokenHash = await mintSignInToken(admin, account.email);
    const { error } = await supabase.auth.verifyOtp({ type: 'magiclink', token_hash: tokenHash });
    if (error) throw error;
  };
  const [companyId, signedIn] = await Promise.all([
    syncCompany(admin, payload, account.userId),
    signIn().then(() => true, () => false),
  ]);
  if (!signedIn) return fail('Signing in with Northem did not complete. Try again.');

  const requested = saved.next || '/dashboard';
  const next = /^\/(?!\/)[^@\\]*$/.test(requested) ? requested : '/dashboard';
  const res = NextResponse.redirect(`${origin}${next}`);
  res.cookies.delete({ name: 'partner_state_northem', path: '/auth/partner/northem' });
  // Lets the app show the Northem Suite switcher. Not a credential.
  res.cookies.set('nm_suite', companyId ? '1' : '0', { path: '/', sameSite: 'lax', secure: origin.startsWith('https://'), maxAge: 60 * 60 * 24 * 365 });
  return res;
}

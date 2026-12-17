import { type NextRequest, NextResponse } from 'next/server';
import { updateSession } from '@/lib/supabase/middleware';

// Paths that are entirely public — skip session refresh to avoid
// an unnecessary Supabase roundtrip for unauthenticated visitors.
const PUBLIC_PREFIXES = [
  '/about', '/roadmap', '/trust', '/blog', '/legal', '/changelog', '/press', '/testimonials',
  '/feedback', '/contribute', '/licenses', '/sitemap-visual', '/compare',
  '/translations', '/tutorials', '/quotes', '/api/rss', '/api/og', '/mcp/',
];

function isPublicPath(pathname: string): boolean {
  if (pathname === '/') return true;
  // MCP clients authenticate with a bearer token, carry no cookies and often a
  // short user agent the bot filter would reject. The route does its own auth
  // and rate limiting. (/api/mcp/tokens is a normal cookie-session route.)
  if (pathname === '/api/mcp') return true;
  // The Northem portal's signed server-to-server team calls (same reasoning).
  if (pathname === '/api/northem/team') return true;
  // App Store and Google Play notifications come from a few shared server IPs;
  // the routes verify Apple's signature / Google's state themselves.
  if (pathname === '/api/webhooks/app-store' || pathname === '/api/webhooks/google-play') return true;
  return PUBLIC_PREFIXES.some((p) => pathname.startsWith(p));
}

// The home page is static, so the redirects it used to make itself happen here,
// from cookies and the user agent alone (no network): the desktop app and
// local-mode users never see the marketing page.
function homeRedirect(request: NextRequest): NextResponse | null {
  const c = request.cookies;
  let to: string | null = null;
  if ((request.headers.get('user-agent') || '').includes('Electron')) {
    to = c.get('ss-onboarding-completed')?.value === '1' ? '/dashboard' : '/desktop-onboarding';
  } else if (c.get('ss-local-mode')?.value === '1') {
    to = '/dashboard';
  }
  if (!to) return null;
  const url = request.nextUrl.clone();
  url.pathname = to;
  url.search = '';
  return NextResponse.redirect(url);
}

export async function middleware(request: NextRequest) {
  if (request.nextUrl.pathname === '/') {
    const r = homeRedirect(request);
    if (r) return r;
  }
  if (isPublicPath(request.nextUrl.pathname)) {
    return NextResponse.next();
  }
  return await updateSession(request);
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|api/rss|feed\\.xml|feed$|rss\\.xml|rss$|ref/|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};

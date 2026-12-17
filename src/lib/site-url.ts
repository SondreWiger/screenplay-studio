const PUBLIC_ORIGIN = 'https://screenplaystudio.fun';

/**
 * The public origin for canonicals, sitemaps, RSS and share cards.
 * A localhost value is ignored in production builds: one leaked dev URL in the
 * host's env once made every canonical and og:image point at localhost:3000.
 */
export function siteUrl(): string {
  const env = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, '');
  if (!env) return PUBLIC_ORIGIN;
  if (process.env.NODE_ENV === 'production' && /\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)([:/]|$)/.test(env)) return PUBLIC_ORIGIN;
  return env;
}

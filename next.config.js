/** @type {import('next').NextConfig} */
const isElectron = process.env.ELECTRON_BUILD === 'true';

const nextConfig = {
  // Electron uses static export; web uses default (standalone)
  output: isElectron ? 'standalone' : undefined,
  swcMinify: true,
  compress: true,
  eslint: {
    ignoreDuringBuilds: false,
  },
  typescript: {
    ignoreBuildErrors: false,
  },
  // Faster startup in Electron by disabling source maps
  ...(isElectron ? {
    productionBrowserSourceMaps: false,
  } : {}),

  // ── Strip console.* in production builds ─────────────────
  // (Turbopack used in dev doesn't support this key — guard it)
  ...(process.env.NODE_ENV === 'production' ? {
    compiler: {
      removeConsole: { exclude: ['error', 'warn'] },
    },
  } : {}),

  images: {
    unoptimized: isElectron, // Electron local server can't optimize images
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '*.supabase.co',
        pathname: '/storage/v1/**',
      },
      {
        protocol: 'https',
        hostname: 'framerusercontent.com',
      },
      {
        protocol: 'https',
        hostname: 'i.pinimg.com',
      },
      {
        protocol: 'https',
        hostname: '*.pinimg.com',
      },
    ],
    // Serve modern formats first
    formats: ['image/avif', 'image/webp'],
    // Cache optimized images for 7 days at the CDN/browser
    minimumCacheTTL: 604800,
  },

  experimental: {
    ...(isElectron ? {} : {
      serverActions: {
        bodySizeLimit: '10mb',
      },
    }),
    // Tree-shake icon/utility libraries — biggest single bundle win
    optimizePackageImports: [
      'lucide-react',
      'date-fns',
      'sonner',
      '@radix-ui/react-dialog',
      '@radix-ui/react-dropdown-menu',
      '@radix-ui/react-select',
      '@radix-ui/react-tooltip',
    ],
  },

  async headers() {
    return [
      {
        // ── Security headers for every route ───────────────
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-XSS-Protection', value: '1; mode=block' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
          // allow-popups: PayPal checkout opens a popup that must talk back.
          // No COEP — nothing needs cross-origin isolation, and require-corp
          // blocked YouTube embeds and third-party avatars.
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
          { key: 'X-DNS-Prefetch-Control', value: 'on' },
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), interest-cohort=(), browsing-topics=()' },
          { key: 'X-Permitted-Cross-Domain-Policies', value: 'none' },
          // Blanket AI training opt-out on every page
          { key: 'X-Robots-Tag', value: 'noai, noimageai' },
          {
            // The only CSP. Browsers enforce every CSP header they receive, so a
            // second policy (the middleware used to set one) silently narrows
            // this one — that is what blocked Supabase audio and avatars.
            key: 'Content-Security-Policy',
            value: [
              "default-src 'self'",
              "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' https://va.vercel-scripts.com https://vercel.live https://www.paypal.com https://www.paypalobjects.com",
              "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
              "font-src 'self' https://fonts.gstatic.com data:",
              "img-src 'self' data: blob: https:",
              "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://va.vercel-scripts.com https://vercel.live https://fonts.googleapis.com https://api-m.paypal.com https://api-m.sandbox.paypal.com",
              "media-src 'self' blob: data: https://*.supabase.co",
              "worker-src 'self' blob:",
              "frame-src 'self' https://www.youtube-nocookie.com https://www.youtube.com https://player.vimeo.com https://www.paypal.com https://www.sandbox.paypal.com",
              "frame-ancestors 'none'",
              "base-uri 'self'",
              "form-action 'self' https://www.paypal.com",
              "object-src 'none'",
            ].join('; '),
          },
        ],
      },
      {
        // ── Immutable cache for hashed Next.js static assets ─
        // Production chunks have content-hashed names, so caching them forever
        // is safe — a new build simply requests new URLs.
        //
        // Dev chunks do NOT: the filenames are stable across rebuilds, so
        // `immutable` tells the browser never to revalidate and it keeps
        // serving whatever JS it saw first. Edits stop appearing and errors
        // from since-deleted code keep being thrown, which looks like the fix
        // "not working" rather than a caching problem. Dev must revalidate.
        source: '/_next/static/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: process.env.NODE_ENV === 'production'
              ? 'public, max-age=31536000, immutable'
              : 'no-cache, no-store, must-revalidate',
          },
        ],
      },
      {
        // ── Optimized images served by Next.js image pipeline ─
        source: '/_next/image',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=604800, stale-while-revalidate=86400' },
          { key: 'Vary', value: 'Accept' },
        ],
      },
      {
        // ── Public static files (SVG, icons, manifests, etc.) ─
        source: '/:path*\\.(svg|png|jpg|jpeg|gif|webp|avif|ico|woff2|woff|ttf|otf)',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=2592000, stale-while-revalidate=86400' },
        ],
      },
      {
        // ── Desktop app downloads — cache 1 hour, revalidate ────
        source: '/downloads/:path*',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=3600, stale-while-revalidate=1800' },
        ],
      },
      {
        // Colorbar — allow iframe embedding for broadcast tools
        source: '/colorbar',
        headers: [
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
        ],
      },
      {
        // ── No caching for API routes (except RSS) ──────────
        source: '/api/((?!rss).*)',
        headers: [
          { key: 'Cache-Control', value: 'no-store, no-cache, must-revalidate, proxy-revalidate' },
          { key: 'Pragma', value: 'no-cache' },
          { key: 'Expires', value: '0' },
        ],
      },
      {
        // RSS — cacheable and freely fetchable by feed readers
        source: '/api/rss',
        headers: [
          { key: 'Access-Control-Allow-Origin', value: '*' },
          { key: 'Cache-Control', value: 'public, max-age=3600, s-maxage=3600, stale-while-revalidate=1800' },
        ],
      },
      {
        // Community content — extra AI blocking signal
        source: '/community/:path*',
        headers: [
          { key: 'X-Robots-Tag', value: 'noai, noimageai' },
        ],
      },
      {
        // Share pages — no indexing + no AI
        source: '/share/:path*',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, noai, noimageai' },
        ],
      },
      {
        // User profile pages — no AI training
        source: '/u/:path*',
        headers: [
          { key: 'X-Robots-Tag', value: 'noai, noimageai' },
        ],
      },
    ];
  },
  async rewrites() {
    return [
      // Standard feed URL aliases
      { source: '/feed.xml', destination: '/api/rss' },
      { source: '/feed', destination: '/api/rss' },
      { source: '/rss', destination: '/api/rss' },
      { source: '/rss.xml', destination: '/api/rss' },
    ];
  },
  async redirects() {
    return [
      // Redirect old legal pages to new legal hub
      { source: '/terms', destination: '/legal/terms', permanent: true },
      { source: '/privacy', destination: '/legal/privacy', permanent: true },
      { source: '/content-policy', destination: '/legal/content-policy', permanent: true },
      { source: '/community-guidelines', destination: '/legal/community-guidelines', permanent: true },
      { source: '/acceptable-use', destination: '/legal/acceptable-use', permanent: true },
      // Merged project tools: old links go straight to their replacements
      { source: '/projects/:id/review', destination: '/projects/:id/share', permanent: true },
      { source: '/projects/:id/versions', destination: '/projects/:id/revisions', permanent: true },
      // 4.0: broadcast moved to TVOS. Old links land on the export page.
      ...['wire-desk', 'editorial', 'stories', 'contacts', 'prompter', 'graphics', 'rundown', 'vision-mixer',
        'master-control', 'sources', 'stream-ingest', 'output', 'multiviewer', 'as-run', 'comms', 'mos-devices']
        .map((slug) => ({ source: `/projects/:id/${slug}`, destination: '/projects/:id/broadcast-export', permanent: true })),
      // 4.0: retired tools (src/lib/tool-groups.ts RETIRED_TOOLS)
      { source: '/projects/:id/ai-analysis', destination: '/projects/:id/reports', permanent: true },
      { source: '/projects/:id/invoice', destination: '/projects/:id', permanent: true },
      { source: '/projects/:id/quotes', destination: '/projects/:id', permanent: true },
    ];
  },
  poweredByHeader: false, // Remove X-Powered-By header
};

module.exports = nextConfig;

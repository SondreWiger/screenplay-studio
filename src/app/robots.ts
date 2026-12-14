import { siteUrl } from '@/lib/site-url';
import { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  const baseUrl = siteUrl();

  return {
    rules: [
      {
        userAgent: '*',
        allow: [
          '/',
          '/community/',
          '/legal/',
          '/pro',
          '/support',
          '/blog/',
          '/sitemap-visual',
          '/about',
          '/press',
          '/testimonials',
          '/licenses',
          '/contribute',
          '/feedback',
          '/changelog',
          '/u/',
        ],
        disallow: [
          '/api/',
          '/dashboard',
          '/projects/',
          '/settings',
          '/admin',
          '/onboarding',
          '/messages',
          '/notifications',
          '/auth/',
          '/share/',
          '/company/invite/',
          '/idea-boards',
          '/accountability',
          '/casting',
          '/3add3530-3324-4cf9-89c6-bb33db94b66e',
        ],
      },
      // Block AI *training* crawlers. Answer-engine fetchers (ChatGPT search,
      // Perplexity, DuckAssist) stay allowed: they cite and link, which is how
      // people asking "free Final Draft alternative" find us.
      {
        userAgent: 'GPTBot',
        disallow: ['/'],
      },
      {
        userAgent: 'Google-Extended',
        disallow: ['/'],
      },
      {
        userAgent: 'CCBot',
        disallow: ['/'],
      },
      {
        userAgent: 'anthropic-ai',
        disallow: ['/'],
      },
      {
        userAgent: 'Claude-Web',
        disallow: ['/'],
      },
      {
        userAgent: 'Bytespider',
        disallow: ['/'],
      },
      {
        userAgent: 'Diffbot',
        disallow: ['/'],
      },
      {
        userAgent: 'FacebookBot',
        disallow: ['/'],
      },
      {
        userAgent: 'Omgilibot',
        disallow: ['/'],
      },
      {
        userAgent: 'Applebot-Extended',
        disallow: ['/'],
      },
      {
        userAgent: 'YouBot',
        disallow: ['/'],
      },
      {
        userAgent: 'Amazonbot',
        disallow: ['/'],
      },
      {
        userAgent: 'cohere-ai',
        disallow: ['/'],
      },
      {
        userAgent: 'Meta-ExternalAgent',
        disallow: ['/'],
      },
      // xAI / Grok
      {
        userAgent: 'Grok',
        disallow: ['/'],
      },
      {
        userAgent: 'xAI-Bot',
        disallow: ['/'],
      },
      // AI2 (Allen Institute for AI)
      {
        userAgent: 'Ai2Bot',
        disallow: ['/'],
      },
      // Dataset collectors
      {
        userAgent: 'img2dataset',
        disallow: ['/'],
      },
      {
        userAgent: 'CommonCrawl',
        disallow: ['/'],
      },
      // Mistral AI
      {
        userAgent: 'Mistral-AI',
        disallow: ['/'],
      },
      // PetalBot
      {
        userAgent: 'PetalBot',
        disallow: ['/'],
      },
      // Scrapy (generic scraping framework)
      {
        userAgent: 'Scrapy',
        disallow: ['/'],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}

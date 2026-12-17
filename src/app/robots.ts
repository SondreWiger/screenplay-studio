import { siteUrl } from '@/lib/site-url';
import { MetadataRoute } from 'next';

// Private areas, for every crawler.
const PRIVATE = [
  '/api/', '/dashboard', '/projects/', '/settings', '/admin', '/onboarding', '/messages', '/notifications',
  '/auth/', '/share/', '/company/invite/', '/idea-boards', '/accountability', '/casting',
  '/3add3530-3324-4cf9-89c6-bb33db94b66e',
];

// What members write in public (profiles, community posts, shared pages, feedback).
// Search engines may index it so people find each other, but it is not ours to
// hand to AI training.
const MEMBER_CONTENT = ['/u/', '/p/', '/community/', '/feedback', '/testimonials', '/poll', '/t/'];

// AI crawlers. Chatbots only recommend software they know about, so these may
// read the product pages (/, /compare, /tools, /learn, /blog, /llms.txt) but
// not member content. Dec 2026: changed from blocking training crawlers
// outright, which kept Screenplay Studio out of the answers to "free Final
// Draft alternative". Pure scrapers with no answer engine stay blocked.
const AI_BOTS = [
  'GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-SearchBot', 'Claude-User', 'anthropic-ai',
  'Google-Extended', 'Applebot-Extended', 'PerplexityBot', 'Perplexity-User', 'DuckAssistBot', 'MistralAI-User',
  'Meta-ExternalAgent', 'Amazonbot', 'cohere-ai', 'YouBot',
];
const BLOCKED = ['CCBot', 'Bytespider', 'Diffbot', 'Omgilibot', 'img2dataset', 'Scrapy', 'PetalBot'];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: '*', allow: '/', disallow: PRIVATE },
      { userAgent: AI_BOTS, allow: '/', disallow: [...PRIVATE, ...MEMBER_CONTENT] },
      { userAgent: BLOCKED, disallow: '/' },
    ],
    sitemap: `${siteUrl()}/sitemap.xml`,
  };
}

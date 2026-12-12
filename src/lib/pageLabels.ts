export const PAGE_LABELS: Record<string, string> = {
  overview: 'Overview', script: 'Script Editor', documents: 'Documents',
  characters: 'Characters', locations: 'Locations', scenes: 'Scenes',
  episodes: 'Episodes',
  'arc-planner': 'Arc Planner',
  shots: 'Shot List', schedule: 'Schedule', ideas: 'Ideas', 'idea-starter': 'Idea Starter',
  budget: 'Budget', team: 'Team', settings: 'Settings',
  mindmap: 'Mind Map', moodboard: 'Mood Board', messages: 'Messages', chat: 'Chat',
  storyboard: 'Storyboard', onset: 'On Set', comments: 'Comments',
  showcase: 'Showcase', share: 'Share', analytics: 'Analytics',
  export: 'Advanced Export', drafts: 'Printed Drafts', revisions: 'Revisions', casting: 'Casting', actors: 'Actors', 'ai-analysis': 'Script Analysis',
  corkboard: 'Corkboard', 'beat-sheet': 'Beat Sheet', invoice: 'Invoice Generator',
  submissions: 'Submission Tracker', breakdown: 'Production Breakdown',
  continuity: 'Continuity Sheet', 'call-sheet': 'Call Sheet',
  dood: 'Day Out of Days', coverage: 'Script Coverage',
  'table-read': 'Table Read', 'camera-reports': 'Camera Reports',
  'safety-plan': 'Safety Plan', treatment: 'Treatment',
  'production-overview': 'Production Overview',
  quotes: 'Set Quotes',
  checklist: 'Checklist', 'broadcast-export': 'Broadcast moved to TVOS',
  gear: 'Gear', 'schedule-pack': 'Day Pack', sides: 'Sides', 'one-liner': 'One-liner',
  'sound-design': 'Sound Design', 'voice-cast': 'Voice Cast',
  ensemble: 'Ensemble',
  cues: 'Cue Sheet',
  // Novel
  manuscript: 'Manuscript',
  'writing-goals': 'Goals & Sprints',
  timeline: 'Story Timeline',
  'prose-analysis': 'Prose Analysis',
  'book-export': 'Export Book',
  'query-kit': 'Query Kit',
  'production-team': 'Production Team',
  rehearsal: 'Rehearsal',

  // Pro tool suite (see lib/pro-tools/tools.ts) — 'locations' is already mapped above
  pro: 'Studio Tools',
  portfolio: 'Portfolio',
  accounting: 'Production Accounting',
  rights: 'Rights & Clearances',
  distribution: 'Distribution Pipeline',
  'crew-portal': 'Crew Portal',
  departments: 'Departments',
  compliance: 'Insurance & Compliance',
  'script-supervising': 'Script Supervising',
  'vfx-tracking': 'VFX Tracking',
  'music-sound': 'Music & Sound',
  talent: 'Talent Management',
  vendors: 'Vendor Management',
  safety: 'Stunts & Safety',
  greenlight: 'Greenlight & Financing',
  festival: 'Festival Strategy',
  'tax-incentives': 'Tax Incentives',
  multilang: 'Localisation',
  'broadcast-compliance': 'Broadcast Compliance',
  archival: 'Archival',
  'post-production': 'Post-Production',
  marketing: 'Marketing & PR',
  legal: 'Legal & Contracts',
  crowdfunding: 'Crowdfunding',
  'box-office': 'Box Office & Revenue',
  travel: 'Travel & Accommodation',
  catering: 'Catering & Craft',
  sustainability: 'Sustainability',
  extras: 'Extras & Background',
  equipment: 'Equipment Rentals',
  wrap: 'Wrap & Completion',
  newsletter: 'Production Newsletter',
  dailies: 'Dailies',
  deliverables: 'Delivery Checklist',
  unions: 'Unions & Guilds',
  residuals: 'Residuals & Royalties',
  screenings: 'Test Screenings',
};

export function getPageSection(pathname: string, projectId: string): string {
  const prefix = `/projects/${projectId}/`;
  if (!pathname.startsWith(prefix)) return 'overview';
  const rest = pathname.slice(prefix.length).split('?')[0].split('#')[0];
  const first = rest.split('/')[0];
  return first || 'overview';
}

/**
 * Like getPageSection, but resolves Pro tools to their own slug so
 * `/projects/x/pro/rights` reads as "Rights & Clearances" rather than "Pro Tools".
 */
export function getPageLabelKey(pathname: string, projectId: string): string {
  const section = getPageSection(pathname, projectId);
  if (section !== 'pro') return section;
  const prefix = `/projects/${projectId}/pro/`;
  if (!pathname.startsWith(prefix)) return section;
  const slug = pathname.slice(prefix.length).split('?')[0].split('#')[0].split('/')[0];
  return slug && PAGE_LABELS[slug] ? slug : section;
}

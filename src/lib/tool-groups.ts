/**
 * 4.0 cleanup (rule 6): many tools that look at the same thing become tabs of
 * one page. The pages stay where they are (their URLs keep working); the
 * sidebar shows one entry per group and the page shows the group's tabs.
 * Retired tools leave the sidebar and their old links redirect (next.config.js).
 */
export interface ToolGroup {
  id: string;
  label: string;
  /** Slugs under /projects/:id/, in tab order. The first one present is the sidebar entry. */
  tabs: Array<{ slug: string; label: string }>;
}

export const TOOL_GROUPS: ToolGroup[] = [
  { id: 'structure', label: 'Structure', tabs: [
    { slug: 'beat-sheet', label: 'Beat Sheet' }, { slug: 'arc-planner', label: 'Arcs' }, { slug: 'corkboard', label: 'Corkboard' },
    { slug: 'one-liner', label: 'One-liner' }, { slug: 'mindmap', label: 'Mind Map' }] },
  { id: 'shoot-day', label: 'Shoot Day', tabs: [
    { slug: 'onset', label: 'On Set' }, { slug: 'production-overview', label: 'War Room' }, { slug: 'schedule-pack', label: 'Day Pack' }, { slug: 'sides', label: 'Sides' }, { slug: 'camera-reports', label: 'Camera Reports' },
    { slug: 'continuity', label: 'Continuity' }] },
  { id: 'reports', label: 'Reports', tabs: [
    { slug: 'reports', label: 'Reports' }, { slug: 'analytics', label: 'Analytics' }, { slug: 'coverage', label: 'Coverage' },
    { slug: 'prose-analysis', label: 'Prose' }] },
  { id: 'cast', label: 'Cast', tabs: [
    { slug: 'casting', label: 'Casting' }, { slug: 'actors', label: 'Actors' }, { slug: 'voice-cast', label: 'Voice Cast' },
    { slug: 'ensemble', label: 'Ensemble' }] },
  { id: 'revisions', label: 'Revisions', tabs: [
    { slug: 'revisions', label: 'Revisions' }, { slug: 'compare', label: 'Compare' }, { slug: 'drafts', label: 'Printed Drafts' }] },
  { id: 'export', label: 'Export', tabs: [
    { slug: 'export', label: 'PDF & files' }, { slug: 'export-docx', label: 'Word' }, { slug: 'book-export', label: 'Book' }] },
  { id: 'team', label: 'Team', tabs: [
    { slug: 'team', label: 'Team' }, { slug: 'crew', label: 'Crew View' }, { slug: 'production-team', label: 'Production Team' }] },
  { id: 'ideas', label: 'Ideas', tabs: [{ slug: 'ideas', label: 'Ideas' }, { slug: 'idea-starter', label: 'Idea Starter' }] },
  { id: 'breakdown', label: 'Breakdown', tabs: [{ slug: 'breakdown', label: 'Breakdown' }, { slug: 'auto-breakdown', label: 'Auto' }] },
  { id: 'share', label: 'Share', tabs: [{ slug: 'share', label: 'Share' }, { slug: 'showcase', label: 'Showcase' }] },
  { id: 'pitch', label: 'Pitch', tabs: [{ slug: 'pitch-deck', label: 'Pitch Deck' }, { slug: 'press-kit', label: 'Press Kit' }] },
  { id: 'submissions', label: 'Submissions', tabs: [{ slug: 'submissions', label: 'Submissions' }, { slug: 'query-kit', label: 'Query Kit' }] },
  { id: 'settings', label: 'Settings', tabs: [{ slug: 'settings', label: 'Settings' }, { slug: 'branding', label: 'Branding' }] },
];

/** Tools leaving the sidebar in 4.0, and where their old links go. */
export const RETIRED_TOOLS: Record<string, string> = {
  'ai-analysis': 'reports', // AI script analysis retired, in line with "no AI writing"
  invoice: '',              // invoicing isn't a writing tool
  quotes: '',               // Set Quotes
};

export function slugOf(href: string): string {
  return href.split('/')[3] ?? '';
}

export function groupOf(slug: string): ToolGroup | undefined {
  return TOOL_GROUPS.find((g) => g.tabs.some((t) => t.slug === slug));
}

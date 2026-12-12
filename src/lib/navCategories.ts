export type NavItem = {
  label: string; href: string; icon: string;
  always?: boolean; production?: boolean; collab?: boolean;
  contentCreator?: boolean; filmOnly?: boolean;
  /** Studio tier tool suite — shown only to Studio users. */
  pro?: boolean;
};
export type NavCategory = { id?: string; category: string; items: NavItem[] };

/** The shape `getNavCategories` needs to pick a nav for a project. */
export type ProjectNavFlags = {
  isTvProduction: boolean;
  isAudioDrama: boolean;
  isStagePlay: boolean;
  isContentCreator: boolean;
  isEpisodic: boolean;
  isNovel: boolean;
  isViewer: boolean;
};

const CREATOR_PROJECT_TYPES = ['youtube', 'tiktok', 'podcast', 'educational', 'livestream'];
const CREATOR_SCRIPT_TYPES = ['youtube', 'tiktok'];

/**
 * Derive the nav flags from a project. Kept here so the sidebar, the command
 * palette and anything else that needs a project's tool list agree.
 */
export function getProjectNavFlags(
  project: { project_type?: string | null; script_type?: string | null } | null | undefined,
  isViewer = false,
): ProjectNavFlags {
  const projectType = project?.project_type || '';
  const scriptType = project?.script_type || '';
  return {
    isContentCreator: CREATOR_PROJECT_TYPES.includes(projectType) || CREATOR_SCRIPT_TYPES.includes(scriptType),
    isTvProduction: projectType === 'tv_production',
    isAudioDrama: projectType === 'audio_drama' || scriptType === 'audio_drama',
    isStagePlay: projectType === 'stage_play' || scriptType === 'stageplay',
    isEpisodic: scriptType === 'episodic',
    isNovel: projectType === 'novel' || scriptType === 'novel',
    isViewer,
  };
}

import { TOOL_GROUPS, RETIRED_TOOLS, groupOf, slugOf } from './tool-groups';

type NavOptions = {
  isTvProduction: boolean;
  isAudioDrama: boolean;
  isStagePlay: boolean;
  isContentCreator: boolean;
  isEpisodic: boolean;
  isNovel?: boolean;
  isViewer: boolean;
};

/**
 * The sidebar for a project. 4.0: one entry per tool group (tool-groups.ts),
 * retired tools removed. The page shows the group's other tools as tabs.
 */
export function getNavCategories(projectId: string, options: NavOptions): NavCategory[] {
  const full = buildNavCategories(projectId, options);
  const present = new Set(full.flatMap((c) => c.items.map((i) => slugOf(i.href))));
  const seenGroups = new Set<string>();
  return full
    .map((cat) => ({
      ...cat,
      items: cat.items.flatMap((item): NavItem[] => {
        const slug = slugOf(item.href);
        if (slug in RETIRED_TOOLS) return [];
        const g = groupOf(slug);
        if (!g) return [item];
        if (seenGroups.has(g.id)) return [];
        seenGroups.add(g.id);
        // The group's entry opens its first tab this project has.
        const first = g.tabs.find((t) => present.has(t.slug))!;
        const href = `/projects/${projectId}/${first.slug}`;
        const label = g.id === 'settings' ? 'Settings' : g.tabs.filter((t) => present.has(t.slug)).length > 1 ? g.label : item.label;
        return [{ ...item, href, label, icon: first.slug === slug ? item.icon : (full.flatMap((c) => c.items).find((i) => slugOf(i.href) === first.slug)?.icon ?? item.icon) }];
      }),
    }))
    .filter((cat) => cat.items.length > 0);
}

/** Tabs for the page at `pathname`: the group's tools this project type has. */
export function getToolTabs(projectId: string, options: NavOptions, pathname: string) {
  const slug = pathname.split('/')[3] ?? '';
  const g = groupOf(slug);
  if (!g) return null;
  const present = new Set(buildNavCategories(projectId, options).flatMap((c) => c.items.map((i) => slugOf(i.href))));
  present.add(slug);
  const tabs = g.tabs.filter((t) => present.has(t.slug)).map((t) => ({ ...t, href: `/projects/${projectId}/${t.slug}`, active: t.slug === slug }));
  return tabs.length > 1 ? { group: g, tabs } : null;
}

export { TOOL_GROUPS };

function buildNavCategories(
  projectId: string,
  options: {
    isTvProduction: boolean;
    isAudioDrama: boolean;
    isStagePlay: boolean;
    isContentCreator: boolean;
    isEpisodic: boolean;
    isNovel?: boolean;
    isViewer: boolean;
  }
): NavCategory[] {
  const { isTvProduction, isAudioDrama, isStagePlay, isContentCreator, isEpisodic, isNovel, isViewer } = options;
  const p = `/projects/${projectId}`;

  if (isTvProduction) return tvNav(p);
  if (isNovel) return novelNav(p, isViewer);
  if (isAudioDrama) return audioDramaNav(p);
  if (isStagePlay) return stagePlayNav(p, isViewer);
  if (isContentCreator) return contentCreatorNav(p);
  return filmNav(p, isEpisodic, isViewer);
}

function filmNav(p: string, isEpisodic: boolean, isViewer: boolean): NavCategory[] {
  return [
    { category: '', items: [{ label: 'Overview', href: p, icon: 'overview', always: true }] },
    {
      category: 'Write',
      items: [
        ...(isEpisodic ? [{ label: 'Episodes', href: `${p}/episodes`, icon: 'episodes', always: true }] : []),
        { label: 'Script', href: `${p}/script`, icon: 'script', always: true },
        { label: 'Arc Planner', href: `${p}/arc-planner`, icon: 'arc-planner', always: true },
        { label: 'Beat Sheet', href: `${p}/beat-sheet`, icon: 'beat-sheet', always: true },
        { label: 'Notes Rounds', href: `${p}/notes-rounds`, icon: 'notes-rounds', always: true },
        { label: 'Idea Starter', href: `${p}/idea-starter`, icon: 'idea-starter', always: true },
        { label: 'Ideas', href: `${p}/ideas`, icon: 'ideas', always: true },
        { label: 'Worldbuilding', href: `${p}/worldbuilding`, icon: 'worldbuilding', always: true },
        { label: 'Documents', href: `${p}/documents`, icon: 'documents', always: true },
      ],
    },
    {
      id: 'plan', category: 'Plan',
      items: [
        { label: 'Characters', href: `${p}/characters`, icon: 'characters', always: true },
        { label: 'Locations', href: `${p}/locations`, icon: 'locations', production: true },
        { label: 'One-liner', href: `${p}/one-liner`, icon: 'one-liner', always: true },
        { label: 'Scenes', href: `${p}/scenes`, icon: 'scenes', production: true },
        { label: 'Schedule', href: `${p}/schedule`, icon: 'schedule', production: true },
        { label: 'Budget', href: `${p}/budget`, icon: 'budget', production: true },
        { label: 'Breakdown', href: `${p}/breakdown`, icon: 'breakdown', production: true },
        { label: 'Auto-Breakdown', href: `${p}/auto-breakdown`, icon: 'auto-breakdown', always: true },
        { label: 'Call Sheet', href: `${p}/call-sheet`, icon: 'call-sheet', production: true },
      ],
    },
    {
      id: 'on-set', category: 'On Set',
      items: [
        { label: 'War Room', href: `${p}/production-overview`, icon: 'production-overview', production: true },
        { label: 'On Set', href: `${p}/onset`, icon: 'onset', production: true },
        { label: 'Day Pack', href: `${p}/schedule-pack`, icon: 'schedule-pack', production: true },
        { label: 'Sides', href: `${p}/sides`, icon: 'sides', production: true },
        { label: 'Continuity', href: `${p}/continuity`, icon: 'continuity', production: true },
        { label: 'Day Out of Days', href: `${p}/dood`, icon: 'dood', production: true },
        { label: 'Table Read', href: `${p}/table-read`, icon: 'table-read', production: true },
        { label: 'Camera Reports', href: `${p}/camera-reports`, icon: 'camera-reports', production: true },
        { label: 'Safety Plan', href: `${p}/safety-plan`, icon: 'safety-plan', production: true },
      ],
    },
    {
      category: 'Creative',
      items: [
        { label: 'Corkboard', href: `${p}/corkboard`, icon: 'corkboard', production: true },
        { label: 'Shot List', href: `${p}/shots`, icon: 'shots', always: true },
        { label: 'Mood Board', href: `${p}/moodboard`, icon: 'moodboard', always: true },
        { label: 'Pitch Deck', href: `${p}/pitch-deck`, icon: 'pitch-deck', always: true },
        { label: 'Storyboard', href: `${p}/storyboard`, icon: 'storyboard', always: true },
        { label: 'Mind Map', href: `${p}/mindmap`, icon: 'mindmap', always: true },
        { label: 'Set Quotes', href: `${p}/quotes`, icon: 'quotes', always: true },
      ],
    },
    {
      category: 'Team',
      items: [
        { label: 'Crew View', href: `${p}/crew`, icon: 'crew', always: true },
        { label: 'Gear', href: `${p}/gear`, icon: 'gear', production: true },
        { label: 'Chat', href: `${p}/chat`, icon: 'chat', collab: true },
        { label: 'Comments', href: `${p}/comments`, icon: 'comments', collab: true },
        { label: 'Team', href: `${p}/team`, icon: 'team', collab: true },
        { label: 'Casting', href: `${p}/casting`, icon: 'casting', always: true },
        { label: 'Actors', href: `${p}/actors`, icon: 'actors', always: true },
      ],
    },
    {
      category: 'Finish',
      items: [
        { label: 'Export', href: `${p}/export`, icon: 'export', always: true },
        { label: 'Export DOCX', href: `${p}/export-docx`, icon: 'docx', always: true },
        { label: 'Share', href: `${p}/share`, icon: 'share', always: true },
        { label: 'Submissions', href: `${p}/submissions`, icon: 'submissions', always: true },
        { label: 'Press Kit', href: `${p}/press-kit`, icon: 'presskit', always: true },
        { label: 'Custom Branding', href: `${p}/branding`, icon: 'branding', always: true },
        { label: 'Invoice', href: `${p}/invoice`, icon: 'invoice', always: true },
        { label: 'Analytics', href: `${p}/analytics`, icon: 'analytics', always: true },
        { label: 'Reports', href: `${p}/reports`, icon: 'reports', always: true },
        { label: 'Treatment', href: `${p}/treatment`, icon: 'treatment', always: true },
        { label: 'Script Coverage', href: `${p}/coverage`, icon: 'coverage', always: true },
        { label: 'Script Analysis', href: `${p}/ai-analysis`, icon: 'ai', always: true },
        { label: 'Compare Versions', href: `${p}/compare`, icon: 'compare', always: true },
        { label: 'Revisions', href: `${p}/revisions`, icon: 'revisions', always: true },
        { label: 'Printed Drafts', href: `${p}/drafts`, icon: 'drafts', always: true },
      ],
    },
    {
      category: 'Studio',
      items: [
        { label: 'Studio Tools', href: `${p}/pro`, icon: 'protools', pro: true },
      ],
    },
    ...(!isViewer ? [{ category: '', items: [
      { label: 'Showcase', href: `${p}/showcase`, icon: 'showcase', always: true },
      { label: 'Settings', href: `${p}/settings`, icon: 'settings', always: true },
    ] }] : []),
  ];
}

/**
 * TV production projects: broadcast moved to TVOS in 4.0. What's left is the
 * script and the paperwork, plus the export of the old broadcast data.
 */
function tvNav(p: string): NavCategory[] {
  return [
    { category: '', items: [{ label: 'Overview', href: p, icon: 'overview', always: true }] },
    {
      category: 'Broadcast',
      items: [{ label: 'Moved to TVOS', href: `${p}/broadcast-export`, icon: 'output', always: true }],
    },
    {
      category: 'Writing',
      items: [
        { label: 'Script Editor', href: `${p}/script`, icon: 'script', always: true },
        { label: 'Idea Starter', href: `${p}/idea-starter`, icon: 'idea-starter', always: true },
        { label: 'Schedule', href: `${p}/schedule`, icon: 'schedule', always: true },
        { label: 'Documents', href: `${p}/documents`, icon: 'documents', always: true },
      ],
    },
    {
      category: 'Collaboration',
      items: [
        { label: 'Chat', href: `${p}/chat`, icon: 'chat', collab: true },
        { label: 'Team', href: `${p}/team`, icon: 'team', collab: true },
      ],
    },
  ];
}

// Books and short stories: no scenes, shots or production. Everything here is
// free — none of these icon keys map to a gated feature flag.
function novelNav(p: string, isViewer: boolean): NavCategory[] {
  return [
    { category: '', items: [{ label: 'Overview', href: p, icon: 'overview', always: true }] },
    {
      category: 'Write',
      items: [
        { label: 'Manuscript', href: `${p}/manuscript`, icon: 'manuscript', always: true },
        { label: 'Goals & Sprints', href: `${p}/writing-goals`, icon: 'writing-goals', always: true },
        { label: 'Idea Starter', href: `${p}/idea-starter`, icon: 'idea-starter', always: true },
        { label: 'Ideas', href: `${p}/ideas`, icon: 'ideas', always: true },
        { label: 'Research', href: `${p}/documents`, icon: 'documents', always: true },
      ],
    },
    {
      category: 'Story Bible',
      items: [
        { label: 'Characters', href: `${p}/characters`, icon: 'characters', always: true },
        { label: 'Places', href: `${p}/locations`, icon: 'locations', always: true },
        { label: 'Worldbuilding', href: `${p}/worldbuilding`, icon: 'worldbuilding', always: true },
        { label: 'Timeline', href: `${p}/timeline`, icon: 'story-timeline', always: true },
        { label: 'Plot Structure', href: `${p}/beat-sheet`, icon: 'beat-sheet', always: true },
        { label: 'Arc Planner', href: `${p}/arc-planner`, icon: 'arc-planner', always: true },
        { label: 'Mind Map', href: `${p}/mindmap`, icon: 'mindmap', always: true },
        { label: 'Mood Board', href: `${p}/moodboard`, icon: 'moodboard', always: true },
      ],
    },
    {
      category: 'Revise',
      items: [
        { label: 'Prose Analysis', href: `${p}/prose-analysis`, icon: 'prose-analysis', always: true },
        { label: 'Notes Rounds', href: `${p}/notes-rounds`, icon: 'notes-rounds', always: true },
        { label: 'Comments', href: `${p}/comments`, icon: 'comments', collab: true },
      ],
    },
    {
      category: 'Publish',
      items: [
        { label: 'Export Book', href: `${p}/book-export`, icon: 'book-export', always: true },
        { label: 'Query Kit', href: `${p}/query-kit`, icon: 'query-kit', always: true },
        { label: 'Submissions', href: `${p}/submissions`, icon: 'submissions', always: true },
      ],
    },
    {
      category: 'Collaboration',
      items: [
        { label: 'Chat', href: `${p}/chat`, icon: 'chat', collab: true },
        { label: 'Team', href: `${p}/team`, icon: 'team', collab: true },
      ],
    },
    ...(!isViewer ? [{ category: '', items: [
      { label: 'Showcase', href: `${p}/showcase`, icon: 'showcase', always: true },
      { label: 'Settings', href: `${p}/settings`, icon: 'settings', always: true },
    ] }] : []),
  ];
}

function audioDramaNav(p: string): NavCategory[] {
  return [
    { category: '', items: [{ label: 'Overview', href: p, icon: 'overview', always: true }] },
    {
      category: 'Writing',
      items: [
        { label: 'Episodes', href: `${p}/episodes`, icon: 'episodes', always: true },
        { label: 'Script', href: `${p}/script`, icon: 'script', always: true },
        { label: 'Arc Planner', href: `${p}/arc-planner`, icon: 'arc-planner', always: true },
        { label: 'Documents', href: `${p}/documents`, icon: 'documents', always: true },
        { label: 'Idea Starter', href: `${p}/idea-starter`, icon: 'idea-starter', always: true },
        { label: 'Ideas', href: `${p}/ideas`, icon: 'ideas', always: true },
        { label: 'Worldbuilding', href: `${p}/worldbuilding`, icon: 'worldbuilding', always: true },
      ],
    },
    {
      category: 'Cast & World',
      items: [
        { label: 'Voice Cast', href: `${p}/voice-cast`, icon: 'voice-cast', always: true },
        { label: 'Characters', href: `${p}/characters`, icon: 'characters', always: true },
        { label: 'Locations', href: `${p}/locations`, icon: 'locations', always: true },
        { label: 'Mind Map', href: `${p}/mindmap`, icon: 'mindmap', always: true },
        { label: 'Mood Board', href: `${p}/moodboard`, icon: 'moodboard', always: true },
      ],
    },
    {
      category: 'Sound',
      items: [
        { label: 'Sound Design', href: `${p}/sound-design`, icon: 'sound-design', always: true },
        { label: 'Scenes', href: `${p}/scenes`, icon: 'scenes', production: true },
        { label: 'Schedule', href: `${p}/schedule`, icon: 'schedule', production: true },
      ],
    },
    {
      category: 'Collaboration',
      items: [
        { label: 'Chat', href: `${p}/chat`, icon: 'chat', collab: true },
        { label: 'Comments', href: `${p}/comments`, icon: 'comments', collab: true },
        { label: 'Team', href: `${p}/team`, icon: 'team', collab: true },
        { label: 'Crew View', href: `${p}/crew`, icon: 'crew', always: true },
        { label: 'Set Quotes', href: `${p}/quotes`, icon: 'quotes', always: true },
      ],
    },
    {
      category: 'Finish',
      items: [
        { label: 'Share', href: `${p}/share`, icon: 'share', always: true },
        { label: 'Export', href: `${p}/export`, icon: 'export', always: true },
        { label: 'Script Analysis', href: `${p}/ai-analysis`, icon: 'ai', always: true },
        { label: 'Revisions', href: `${p}/revisions`, icon: 'revisions', always: true },
        { label: 'Printed Drafts', href: `${p}/drafts`, icon: 'drafts', always: true },
        { label: 'Casting', href: `${p}/casting`, icon: 'casting', always: true },
        { label: 'Actors', href: `${p}/actors`, icon: 'actors', always: true },
        { label: 'Press Kit', href: `${p}/press-kit`, icon: 'presskit', always: true },
      ],
    },
    {
      category: 'Studio',
      items: [
        { label: 'Studio Tools', href: `${p}/pro`, icon: 'protools', pro: true },
      ],
    },
  ];
}

function stagePlayNav(p: string, isViewer: boolean): NavCategory[] {
  return [
    { category: '', items: [{ label: 'Overview', href: p, icon: 'overview', always: true }] },
    {
      category: 'Writing',
      items: [
        { label: 'Arc Planner', href: `${p}/arc-planner`, icon: 'arc-planner', always: true },
        { label: 'Script', href: `${p}/script`, icon: 'script', always: true },
        { label: 'Notes Rounds', href: `${p}/notes-rounds`, icon: 'notes-rounds', always: true },
        { label: 'Documents', href: `${p}/documents`, icon: 'documents', always: true },
        { label: 'Idea Starter', href: `${p}/idea-starter`, icon: 'idea-starter', always: true },
        { label: 'Ideas', href: `${p}/ideas`, icon: 'ideas', always: true },
        { label: 'Worldbuilding', href: `${p}/worldbuilding`, icon: 'worldbuilding', always: true },
      ],
    },
    {
      category: 'Company',
      items: [
        { label: 'Ensemble', href: `${p}/ensemble`, icon: 'cast', always: true },
        { label: 'Characters', href: `${p}/characters`, icon: 'characters', always: true },
        { label: 'Production Team', href: `${p}/production-team`, icon: 'team', always: true },
        { label: 'Mood Board', href: `${p}/moodboard`, icon: 'moodboard', always: true },
      ],
    },
    {
      category: 'Production',
      items: [
        { label: 'One-liner', href: `${p}/one-liner`, icon: 'one-liner', always: true },
        { label: 'Cue Sheet', href: `${p}/cues`, icon: 'checklist', always: true },
        { label: 'Scenes', href: `${p}/scenes`, icon: 'scenes', production: true },
        { label: 'Schedule', href: `${p}/schedule`, icon: 'schedule', production: true },
        { label: 'Budget', href: `${p}/budget`, icon: 'budget', production: true },
      ],
    },
    {
      category: 'Collaboration',
      items: [
        { label: 'Chat', href: `${p}/chat`, icon: 'chat', collab: true },
        { label: 'Comments', href: `${p}/comments`, icon: 'comments', collab: true },
        { label: 'Team', href: `${p}/team`, icon: 'team', collab: true },
        { label: 'Crew View', href: `${p}/crew`, icon: 'crew', always: true },
        { label: 'Set Quotes', href: `${p}/quotes`, icon: 'quotes', always: true },
      ],
    },
    {
      category: 'Finish',
      items: [
        { label: 'Share', href: `${p}/share`, icon: 'share', always: true },
        { label: 'Export', href: `${p}/export`, icon: 'export', always: true },
        { label: 'Script Analysis', href: `${p}/ai-analysis`, icon: 'ai', always: true },
        { label: 'Revisions', href: `${p}/revisions`, icon: 'revisions', always: true },
        { label: 'Printed Drafts', href: `${p}/drafts`, icon: 'drafts', always: true },
        { label: 'Casting', href: `${p}/casting`, icon: 'casting', always: true },
        { label: 'Actors', href: `${p}/actors`, icon: 'actors', always: true },
        { label: 'Press Kit', href: `${p}/press-kit`, icon: 'presskit', always: true },
      ],
    },
    {
      category: 'Studio',
      items: [
        { label: 'Studio Tools', href: `${p}/pro`, icon: 'protools', pro: true },
      ],
    },
    ...(!isViewer ? [{ category: '', items: [
      { label: 'Showcase', href: `${p}/showcase`, icon: 'showcase', always: true },
      { label: 'Settings', href: `${p}/settings`, icon: 'settings', always: true },
    ] }] : []),
  ];
}

function contentCreatorNav(p: string): NavCategory[] {
  return [
    { category: '', items: [{ label: 'Overview', href: p, icon: 'overview', always: true }] },
    {
      category: 'Script',
      items: [
        { label: 'Script', href: `${p}/script`, icon: 'script', always: true },
        { label: 'Idea Starter', href: `${p}/idea-starter`, icon: 'idea-starter', always: true },
        { label: 'Ideas', href: `${p}/ideas`, icon: 'ideas', always: true },
        { label: 'Worldbuilding', href: `${p}/worldbuilding`, icon: 'worldbuilding', always: true },
        { label: 'Documents', href: `${p}/documents`, icon: 'documents', always: true },
      ],
    },
    {
      category: 'Video',
      items: [
        { label: 'Thumbnails', href: `${p}/thumbnails`, icon: 'thumbnails', always: true },
        { label: 'B-Roll', href: `${p}/broll`, icon: 'shots', always: true },
        { label: 'Storyboard', href: `${p}/storyboard`, icon: 'storyboard', always: true },
        { label: 'Mood Board', href: `${p}/moodboard`, icon: 'moodboard', always: true },
        { label: 'Mind Map', href: `${p}/mindmap`, icon: 'mindmap', always: true },
        { label: 'Shot List', href: `${p}/shots`, icon: 'shots', always: true },
      ],
    },
    {
      category: 'Publish',
      items: [
        { label: 'SEO & Metadata', href: `${p}/seo`, icon: 'seo', always: true },
        { label: 'Sponsors', href: `${p}/sponsors`, icon: 'sponsors', always: true },
        { label: 'Checklist', href: `${p}/checklist`, icon: 'checklist', always: true },
        { label: 'Schedule', href: `${p}/schedule`, icon: 'schedule', production: true },
      ],
    },
    {
      category: 'Collaboration',
      items: [
        { label: 'Chat', href: `${p}/chat`, icon: 'chat', collab: true },
        { label: 'Comments', href: `${p}/comments`, icon: 'comments', collab: true },
        { label: 'Team', href: `${p}/team`, icon: 'team', collab: true },
        { label: 'Set Quotes', href: `${p}/quotes`, icon: 'quotes', always: true },
      ],
    },
    {
      category: 'Finish',
      items: [
        { label: 'Share', href: `${p}/share`, icon: 'share', always: true },
        { label: 'Analytics', href: `${p}/analytics`, icon: 'analytics', always: true },
        { label: 'Revisions', href: `${p}/revisions`, icon: 'revisions', always: true },
        { label: 'Printed Drafts', href: `${p}/drafts`, icon: 'drafts', always: true },
        { label: 'Export', href: `${p}/export`, icon: 'export', always: true },
        { label: 'Script Analysis', href: `${p}/ai-analysis`, icon: 'ai', always: true },
        { label: 'Brand Kit', href: `${p}/branding`, icon: 'branding', always: true },
        { label: 'Casting', href: `${p}/casting`, icon: 'casting', always: true },
        { label: 'Actors', href: `${p}/actors`, icon: 'actors', always: true },
      ],
    },
    {
      category: 'Studio',
      items: [
        { label: 'Studio Tools', href: `${p}/pro`, icon: 'protools', pro: true },
      ],
    },
  ];
}

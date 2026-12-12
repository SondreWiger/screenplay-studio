import { describe, it, expect } from 'vitest';
import { getNavCategories, getProjectNavFlags, getToolTabs } from '@/lib/navCategories';
import { TOOL_GROUPS, RETIRED_TOOLS } from '@/lib/tool-groups';

const flags = (t: string) => getProjectNavFlags({ project_type: t });
const hrefs = (t: string) => getNavCategories('p', flags(t)).flatMap((c) => c.items.map((i) => i.href));

describe('4.0 tool groups', () => {
  it('shows each group once in the sidebar, opening its first tab', () => {
    const film = getNavCategories('p', flags('film')).flatMap((c) => c.items);
    expect(film.filter((i) => i.label === 'Structure')).toHaveLength(1);
    expect(film.find((i) => i.label === 'Structure')!.href).toBe('/projects/p/beat-sheet');
    expect(hrefs('film')).not.toContain('/projects/p/corkboard');
    expect(film.length).toBeLessThanOrEqual(40);
  });

  it('drops retired tools everywhere', () => {
    for (const t of ['film', 'youtube', 'audio_drama', 'stage_play', 'novel']) {
      for (const slug of Object.keys(RETIRED_TOOLS)) expect(hrefs(t)).not.toContain(`/projects/p/${slug}`);
    }
  });

  it('gives a grouped page its tabs, only for tools the project type has', () => {
    const tabs = getToolTabs('p', flags('film'), '/projects/p/corkboard')!;
    expect(tabs.group.id).toBe('structure');
    expect(tabs.tabs.find((t) => t.active)!.slug).toBe('corkboard');
    expect(tabs.tabs.map((t) => t.slug)).toContain('beat-sheet');
    expect(getToolTabs('p', flags('film'), '/projects/p/script')).toBeNull();
  });

  it('no slug is in two groups', () => {
    const slugs = TOOL_GROUPS.flatMap((g) => g.tabs.map((t) => t.slug));
    expect(new Set(slugs).size).toBe(slugs.length);
  });
});

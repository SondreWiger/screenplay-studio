/**
 * Server side of pages and revisions: the one place locked page numbers and
 * eighths are computed. Apps show what this returns; they never page a locked
 * script themselves.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchAll } from '@/lib/supabase/fetch-all';
import { paginate, type PagerElement } from './paginate';
import { printPages } from './pdf';
import { FINAL_DRAFT_A4, FINAL_DRAFT_LETTER, type PageLayout } from './layout';
import {
  lockPages, revisePages, changedPageLabels, diffAgainstIssued, numberScenes, numberLockedScenes, revisionSet,
  type LockedPage, type LockedElementState,
} from './lock';

export class PagesError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

interface ScriptRow {
  id: string;
  project_id: string;
  locked_at: string | null;
  locked_pages: LockedPage[] | null;
  locked_layout: PageLayout | null;
  revision_set: number;
}

async function load(db: SupabaseClient, scriptId: string) {
  const { data: script, error } = await db.from('scripts')
    .select('id, project_id, locked_at, locked_pages, locked_layout, revision_set').eq('id', scriptId).maybeSingle();
  if (error) throw new PagesError(error.message, 500);
  if (!script) throw new PagesError('Script not found', 404);
  const { data: project } = await db.from('projects').select('page_size').eq('id', script.project_id).maybeSingle();
  const rows = await fetchAll<Record<string, unknown>>(() => db.from('script_elements')
    .select('id, element_type, content, scene_number, is_omitted, revision_set').eq('script_id', scriptId).order('sort_key'));
  const elements: PagerElement[] = rows.map((r) => ({
    id: r.id as string, type: r.element_type as string, text: (r.content as string) ?? '',
    sceneNumber: (r.scene_number as string | null) ?? null, omitted: !!r.is_omitted,
  }));
  const s = script as ScriptRow;
  const layout = s.locked_layout ?? (project?.page_size === 'a4' ? FINAL_DRAFT_A4 : FINAL_DRAFT_LETTER);
  return { script: s, elements, layout, rows };
}

async function lastIssued(db: SupabaseClient, scriptId: string): Promise<Map<string, LockedElementState>> {
  const { data } = await db.from('script_revision_sets').select('issued_state').eq('script_id', scriptId)
    .order('set_number', { ascending: false }).limit(1).maybeSingle();
  return new Map(Object.entries((data?.issued_state ?? {}) as Record<string, LockedElementState>));
}

/** Pages with their lines, ready to print. */
export async function printableScript(db: SupabaseClient, scriptId: string, onlyChanged: boolean) {
  const { script, elements, layout } = await load(db, scriptId);
  const { data: meta } = await db.from('scripts').select('title').eq('id', scriptId).maybeSingle();
  if (!script.locked_at || !script.locked_pages) {
    if (onlyChanged) throw new PagesError('Lock the script first: changed pages only exist after a lock', 409);
    const numbered = numberScenes(elements);
    const r = paginate(numbered, layout);
    return {
      pdf: printPages(r.pages.map((p) => ({ label: String(p.index), lines: p.lines })), {
        layout, title: meta?.title, hideFirstPageNumber: true,
        sceneNumbers: Object.fromEntries(numbered.map((e) => [e.id, e.sceneNumber])),
      }),
      title: meta?.title ?? 'Script',
    };
  }
  const numbered = numberLockedScenes(elements);
  const diff = diffAgainstIssued(numbered, await lastIssued(db, scriptId));
  const changed = new Set(diff.changed);
  const pages = revisePages(numbered, script.locked_pages, layout, (id) => changed.has(id), new Set(diff.removedNear));
  const set = revisionSet(script.revision_set);
  const d = new Date();
  const date = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getFullYear()).slice(2)}`;
  const chosen = onlyChanged ? pages.filter((p) => p.changed) : pages;
  if (!chosen.length) throw new PagesError('No pages changed since the last issued set', 409);
  return {
    pdf: printPages(chosen, {
      layout, title: meta?.title, revised: changed, hideFirstPageNumber: !onlyChanged,
      sceneNumbers: Object.fromEntries(numbered.map((e) => [e.id, e.sceneNumber])),
      revisionHeader: `${set.label.toUpperCase()} REVISION - ${date}`,
    }),
    title: `${meta?.title ?? 'Script'}${onlyChanged ? ` ${set.label} pages` : ''}`,
  };
}

/** Pages, labels, scene lengths and what changed since the last issued set. */
export async function scriptPages(db: SupabaseClient, scriptId: string) {
  const { script, elements, layout } = await load(db, scriptId);
  if (!script.locked_at || !script.locked_pages) {
    const r = paginate(numberScenes(elements), layout);
    return {
      locked: false,
      pageCount: r.pages.length,
      pages: r.pages.map((p) => ({ label: String(p.index), startIds: p.startIds, changed: false })),
      scenes: r.scenes,
      changedPages: [] as string[],
      revision: null,
    };
  }
  const numbered = numberLockedScenes(elements);
  const issued = await lastIssued(db, scriptId);
  const diff = diffAgainstIssued(numbered, issued);
  const changed = new Set(diff.changed);
  const pages = revisePages(numbered, script.locked_pages, layout, (id) => changed.has(id), new Set(diff.removedNear));
  const whole = paginate(numbered, layout); // eighths are measured on the flowing script
  return {
    locked: true,
    pageCount: pages.length,
    pages: pages.map((p) => ({ label: p.label, startIds: p.startIds, changed: p.changed })),
    scenes: whole.scenes.map((s) => ({ ...s, sceneNumber: numbered.find((e) => e.id === s.sceneId)?.sceneNumber ?? s.sceneNumber })),
    changedPages: changedPageLabels(pages),
    changedElements: diff.changed,
    revision: revisionSet(script.revision_set),
  };
}

export async function lockScript(db: SupabaseClient, scriptId: string) {
  const { script, elements, layout } = await load(db, scriptId);
  if (script.locked_at) throw new PagesError('Already locked', 409);
  const numbered = numberScenes(elements);
  const pages = lockPages(numbered, layout);
  const sceneNumbers = Object.fromEntries(numbered.filter((e) => e.type === 'scene_heading').map((e) => [e.id, e.sceneNumber]));
  const { error } = await db.rpc('lock_script', { p_script_id: scriptId, p_pages: pages, p_layout: layout, p_scene_numbers: sceneNumbers });
  if (error) throw rpcError(error);
  return { pages: pages.length };
}

export async function issueRevision(db: SupabaseClient, scriptId: string, notes: string | null) {
  const current = await scriptPages(db, scriptId);
  if (!current.locked || !current.revision) throw new PagesError('Lock the script first', 409);
  if (!current.changedPages.length) throw new PagesError('Nothing changed since the last pages', 409);
  const set = current.revision;
  const { error } = await db.rpc('issue_revision_set', {
    p_script_id: scriptId, p_color: set.color, p_pass: set.pass, p_label: set.label,
    p_changed_pages: current.changedPages, p_notes: notes,
  });
  if (error) throw rpcError(error);
  return { set, changedPages: current.changedPages };
}

function rpcError(e: { message: string; code?: string }) {
  if (/pro_required/.test(e.message)) return new PagesError('Locking and coloured revisions are part of Pro', 402);
  if (e.code === '42501') return new PagesError('Only the project owner or an admin can do this', 403);
  return new PagesError(e.message, 400);
}

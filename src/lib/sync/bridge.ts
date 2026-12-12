/**
 * Connects the editor's script store to the op log, for scripts whose
 * `sync_mode` is 'dual' or 'log'. The store keeps working with whole
 * ScriptElement rows; this turns its changes into element ops and turns the
 * synced state back into rows. Scripts in 'legacy' mode never touch it.
 */
import type { ScriptElement } from '@/lib/types';
import { ScriptSyncClient, type SyncTransport, type SyncSnapshot } from './client';
import type { AttrFields, ElementFields, SyncElement } from './ops';

const ATTRS = ['element_type', 'scene_number', 'is_omitted', 'is_revised', 'revision_color', 'metadata'] as const;

export function usesOpLog(script: { sync_mode?: string | null } | null | undefined): boolean {
  return script?.sync_mode === 'dual' || script?.sync_mode === 'log';
}

export function fieldsOf(el: Partial<ScriptElement>): ElementFields {
  return {
    element_type: (el.element_type ?? 'action') as ElementFields['element_type'],
    content: el.content ?? '',
    scene_number: el.scene_number ?? null,
    is_omitted: !!el.is_omitted,
    is_revised: !!el.is_revised,
    revision_color: el.revision_color ?? 'white',
    metadata: (el.metadata as Record<string, unknown>) ?? {},
  };
}

export function attrsChanged(a: Partial<ScriptElement>, b: Partial<ScriptElement>): AttrFields | undefined {
  const out: Record<string, unknown> = {};
  for (const k of ATTRS) {
    const x = a[k as keyof ScriptElement], y = b[k as keyof ScriptElement];
    if (JSON.stringify(x ?? null) !== JSON.stringify(y ?? null)) out[k] = y;
  }
  return Object.keys(out).length ? (out as AttrFields) : undefined;
}

/**
 * Turn a change of the store's rows (prev -> next, both in display order)
 * into ops on the client: deletes, inserts, edits, and moves for rows whose
 * predecessor changed. Used for undo/redo, reorder and bulk replaces.
 */
export function diffIntoClient(client: ScriptSyncClient, prev: ScriptElement[], next: ScriptElement[]) {
  const before = new Map(prev.map((e) => [e.id, e]));
  const nextIds = new Set(next.map((e) => e.id));
  for (const e of prev) if (!nextIds.has(e.id)) client.delete(e.id);
  next.forEach((e, i) => {
    const old = before.get(e.id);
    const afterId = i > 0 ? next[i - 1].id : null;
    if (!old) { client.insert(afterId, fieldsOf(e), e.id); return; }
    if (old !== e) {
      const content = old.content !== e.content ? e.content : undefined;
      const attrs = attrsChanged(old, e);
      if (content !== undefined || attrs) client.edit(e.id, content, attrs);
    }
  });
  // Order: walk the target order and move anything whose predecessor differs.
  next.forEach((e, i) => {
    if (!before.has(e.id)) return;
    const view = client.elements();
    const at = view.findIndex((v) => v.id === e.id);
    const want = i > 0 ? next[i - 1].id : null;
    const have = at > 0 ? view[at - 1].id : null;
    if (want !== have) client.move(e.id, want);
  });
}

/** Rows for the store, keeping each row object when nothing about it changed. */
export function rowsFromClient(client: ScriptSyncClient, scriptId: string, current: ScriptElement[]): ScriptElement[] {
  const byId = new Map(current.map((e) => [e.id, e]));
  return client.elements().map((s: SyncElement, i) => {
    const old = byId.get(s.id);
    const merged = {
      ...(old ?? { script_id: scriptId, created_by: null, last_edited_by: null, created_at: '', updated_at: '', scene_status: null }),
      ...fieldsOf(s as unknown as Partial<ScriptElement>),
      id: s.id,
      sort_order: i,
    } as ScriptElement;
    if (old && old.sort_order === i && old.content === merged.content && !attrsChanged(old, merged)) return old;
    return merged;
  });
}

// Browser plumbing ---------------------------------------------------------

function httpTransport(scriptId: string): SyncTransport {
  const url = `/api/sync/scripts/${scriptId}`;
  const ok = async (r: Response) => {
    if (!r.ok) throw new Error((await r.json().catch(() => null))?.error || `Sync failed (${r.status})`);
    return r.json();
  };
  return {
    push: (body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(ok),
    pull: (since) => fetch(`${url}?since=${since}`).then(ok),
  };
}

function deviceId(): string {
  const k = 'ss:sync-device';
  let id = localStorage.getItem(k);
  if (!id) { id = `web-${crypto.randomUUID()}`; localStorage.setItem(k, id); }
  return id;
}

const SNAP = (id: string) => `ss:sync:${id}`;
const bridges = new Map<string, ScriptSyncClient>();

/** One client per open script, restored from the last saved snapshot so an offline reload loses nothing. */
export function clientFor(scriptId: string): ScriptSyncClient {
  let c = bridges.get(scriptId);
  if (c) return c;
  c = new ScriptSyncClient(deviceId(), httpTransport(scriptId));
  try {
    const saved = localStorage.getItem(SNAP(scriptId));
    if (saved) c.load(JSON.parse(saved) as SyncSnapshot);
  } catch { /* corrupt snapshot: start from the server */ }
  const client = c;
  client.onChange(() => {
    try { localStorage.setItem(SNAP(scriptId), JSON.stringify(client.save())); } catch { /* storage full: the queue still lives in memory */ }
  });
  bridges.set(scriptId, c);
  return c;
}

const timers = new Map<string, ReturnType<typeof setTimeout>>();

/** Sync soon (coalesces bursts of typing). `then` gets the client after a successful round trip. */
export function scheduleSync(scriptId: string, then: (c: ScriptSyncClient) => void, delay = 700) {
  clearTimeout(timers.get(scriptId));
  timers.set(scriptId, setTimeout(async () => {
    const c = clientFor(scriptId);
    try {
      await c.sync();
      then(c);
    } catch {
      // Offline or server error: the queue stays, try again later.
      scheduleSync(scriptId, then, 5000);
    }
  }, delay));
}

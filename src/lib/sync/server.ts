/**
 * Server side of the op log: read state, apply with the engine, commit.
 * Runs as the signed-in user, so row-level security and the write check in
 * sync_commit_ops() decide what they may touch.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchAll } from '@/lib/supabase/fetch-all';
import { applyOps, type ScriptState } from './engine';
import type { ScriptOp, SyncElement, Tombstone, OpResult, LoggedOp } from './ops';

export const ELEMENT_COLUMNS = 'id, sort_key, rev, element_type, content, scene_number, is_omitted, is_revised, revision_color, metadata';
export const MAX_OPS_PER_PUSH = 500;
export const PULL_LIMIT = 2000;

export class SyncError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

function toElement(r: Record<string, unknown>): SyncElement {
  return {
    id: r.id as string,
    sort_key: r.sort_key as string,
    rev: Number(r.rev),
    element_type: r.element_type as SyncElement['element_type'],
    content: (r.content as string) ?? '',
    scene_number: (r.scene_number as string | null) ?? null,
    is_omitted: !!r.is_omitted,
    is_revised: !!r.is_revised,
    revision_color: (r.revision_color as SyncElement['revision_color']) ?? 'white',
    metadata: (r.metadata as Record<string, unknown>) ?? {},
  };
}

async function loadState(db: SupabaseClient, scriptId: string, opIds: string[]): Promise<ScriptState> {
  const { data: script, error } = await db.from('scripts').select('id, op_head').eq('id', scriptId).maybeSingle();
  if (error) throw new SyncError(error.message, 500);
  if (!script) throw new SyncError('Script not found', 404);
  const [rows, tombs, seen] = await Promise.all([
    fetchAll<Record<string, unknown>>(() => db.from('script_elements').select(ELEMENT_COLUMNS).eq('script_id', scriptId).order('sort_key')),
    fetchAll<Record<string, unknown>>(() => db.from('script_element_tombstones').select('element_id, rev, sort_key, fields').eq('script_id', scriptId).order('element_id')),
    opIds.length
      ? db.from('script_ops').select('op_id').eq('script_id', scriptId).in('op_id', opIds).then((r) => r.data ?? [])
      : Promise.resolve([] as { op_id: string }[]),
  ]);
  return {
    head: Number(script.op_head),
    elements: new Map(rows.map((r) => [r.id as string, toElement(r)])),
    tombstones: new Map(tombs.map((t) => [t.element_id as string, {
      id: t.element_id as string, rev: Number(t.rev), sort_key: t.sort_key as string, fields: t.fields as Tombstone['fields'],
    }])),
    seen: new Set(seen.map((s) => s.op_id)),
  };
}

export interface PushResult { head: number; results: OpResult[]; logged: LoggedOp[] }

/** Apply a device's ops. Retries when someone else committed in between. */
export async function pushOps(db: SupabaseClient, scriptId: string, userId: string, clientId: string, ops: ScriptOp[]): Promise<PushResult> {
  if (!Array.isArray(ops)) throw new SyncError('ops must be an array', 400);
  if (ops.length > MAX_OPS_PER_PUSH) throw new SyncError(`At most ${MAX_OPS_PER_PUSH} ops per push`, 413);
  const opIds = ops.map((o) => o?.op_id).filter((x): x is string => typeof x === 'string');
  for (let attempt = 0; attempt < 4; attempt++) {
    const state = await loadState(db, scriptId, opIds);
    const expected = state.head;
    const out = applyOps(state, ops, { client_id: clientId, user_id: userId, newId: () => crypto.randomUUID() });
    if (!out.logged.length) return { head: expected, results: out.results, logged: [] };
    const { data, error } = await db.rpc('sync_commit_ops', {
      p_script_id: scriptId,
      p_expected_head: expected,
      p_client_id: clientId,
      p_logged: out.logged.map((l) => ({ seq: l.seq, op_id: l.op_id, kind: l.kind, element_id: l.element_id, status: l.status === 'noop' || l.status === 'rejected' ? 'applied' : l.status, element: l.element })),
      p_upserts: Array.from(out.upserts.values()),
      p_deletes: Array.from(out.deletes.values()),
    });
    if (!error) return { head: Number(data), results: out.results, logged: out.logged };
    if (/stale_head/.test(error.message) || error.code === '40001' || error.code === '23505') continue;
    if (error.code === '42501') throw new SyncError('You can read this script but not edit it', 403);
    throw new SyncError(error.message, 500);
  }
  throw new SyncError('The script is busy. Try again.', 409);
}

export interface PullResult {
  head: number;
  ops: LoggedOp[];
  /** Set when the device has nothing yet: the whole script. */
  snapshot?: SyncElement[];
  more: boolean;
}

/** Log rows after `since`. since=0 sends a snapshot instead of the whole history. */
export async function pullOps(db: SupabaseClient, scriptId: string, since: number, allowSnapshot = true): Promise<PullResult> {
  const { data: script, error } = await db.from('scripts').select('op_head').eq('id', scriptId).maybeSingle();
  if (error) throw new SyncError(error.message, 500);
  if (!script) throw new SyncError('Script not found', 404);
  const head = Number(script.op_head);
  if (since <= 0 && allowSnapshot) {
    const rows = await fetchAll<Record<string, unknown>>(() => db.from('script_elements').select(ELEMENT_COLUMNS).eq('script_id', scriptId).order('sort_key'));
    // The head was read first. A write between the two reads is in the snapshot
    // and pulled again next time; replaying it in order lands on the same state.
    return { head, ops: [], snapshot: rows.map(toElement), more: false };
  }
  const { data: rows, error: e2 } = await db
    .from('script_ops')
    .select('seq, op_id, kind, element_id, client_id, user_id, status, element, created_at')
    .eq('script_id', scriptId)
    .gt('seq', since)
    .order('seq')
    .limit(PULL_LIMIT);
  if (e2) throw new SyncError(e2.message, 500);
  const ops = (rows ?? []).map((r) => ({ ...r, seq: Number(r.seq), element: r.element ? toElement(r.element) : null })) as LoggedOp[];
  return { head: ops.length ? ops[ops.length - 1].seq : Math.max(since, head), ops, more: ops.length === PULL_LIMIT };
}

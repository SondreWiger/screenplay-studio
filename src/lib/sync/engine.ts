/**
 * Applies script operations to the server's state. Pure: no I/O, so the same
 * rules can be tested to exhaustion and the server route stays thin.
 *
 * Rules (docs/sync.md):
 * - insert: new element. Same id again is a no-op (a retry).
 * - edit, element unchanged since base_rev: applied.
 * - edit, element changed since: three-way text merge. If it can't merge, the
 *   server's text stays and the incoming text becomes a new element right
 *   after it, both flagged. Attributes (type, scene number…) are last write wins.
 * - edit of a deleted element: the element comes back with the edit, flagged.
 *   An edit is never thrown away.
 * - move: last write wins on the sort key.
 * - delete of an element edited since base_rev: not deleted, flagged instead.
 */
import { keyBetween, compareKeys, isValidKey } from './keys';
import { merge3 } from './merge';
import type { ScriptOp, SyncElement, Tombstone, OpResult, LoggedOp, SyncConflictMark, ElementFields } from './ops';

export interface ScriptState {
  head: number;
  elements: Map<string, SyncElement>;
  tombstones: Map<string, Tombstone>;
  /** op_ids already in the log. */
  seen: Set<string>;
}

export interface ApplyContext {
  client_id: string | null;
  user_id: string | null;
  /** Makes ids for conflict copies. Injected so tests are deterministic. */
  newId: () => string;
}

export interface ApplyOutcome {
  results: OpResult[];
  /** New log rows, in sequence order. */
  logged: LoggedOp[];
  /** Elements to upsert and ids to delete, net of the whole batch. */
  upserts: Map<string, SyncElement>;
  deletes: Map<string, Tombstone>;
}

const MAX_CONTENT = 20_000;
/** The database enum is the real check; this only stops junk before it reaches it. */
const TYPE_RE = /^[a-z_]{2,40}$/;
const TYPES = { has: (t: unknown) => typeof t === 'string' && TYPE_RE.test(t) };

function validate(op: ScriptOp): string | null {
  if (!op || typeof op.op_id !== 'string' || !op.op_id) return 'op_id missing';
  if (typeof op.element_id !== 'string' || !op.element_id) return 'element_id missing';
  switch (op.kind) {
    case 'insert':
      if (!isValidKey(op.sort_key)) return 'bad sort_key';
      if (!op.fields || !TYPES.has(op.fields.element_type)) return 'bad element_type';
      if (typeof op.fields.content !== 'string' || op.fields.content.length > MAX_CONTENT) return 'bad content';
      return null;
    case 'edit':
      if (!Number.isInteger(op.base_rev) || op.base_rev < 0) return 'bad base_rev';
      if (op.content !== undefined && (typeof op.content !== 'string' || op.content.length > MAX_CONTENT)) return 'bad content';
      if (op.attrs?.element_type !== undefined && !TYPES.has(op.attrs.element_type)) return 'bad element_type';
      if (op.content === undefined && !op.attrs) return 'empty edit';
      return null;
    case 'move':
      return isValidKey(op.sort_key) ? null : 'bad sort_key';
    case 'delete':
      return Number.isInteger(op.base_rev) && op.base_rev >= 0 ? null : 'bad base_rev';
    default:
      return 'unknown kind';
  }
}

function fieldsOf(el: SyncElement | Tombstone): ElementFields {
  if ('fields' in el) return { ...el.fields };
  const { id: _i, sort_key: _s, rev: _r, ...f } = el;
  return f;
}

function mark(el: SyncElement, m: SyncConflictMark): SyncElement {
  return { ...el, metadata: { ...(el.metadata ?? {}), sync_conflict: m } };
}

/** The smallest sort key after this element's, for placing a conflict copy. */
function nextKeyAfter(state: ScriptState, el: SyncElement): string | null {
  let best: string | null = null;
  for (const e of Array.from(state.elements.values()))
    if (compareKeys(e.sort_key, el.sort_key) > 0 && (best === null || compareKeys(e.sort_key, best) < 0)) best = e.sort_key;
  return best;
}

export function applyOps(state: ScriptState, ops: ScriptOp[], ctx: ApplyContext): ApplyOutcome {
  const out: ApplyOutcome = { results: [], logged: [], upserts: new Map(), deletes: new Map() };

  const log = (op_id: string, kind: LoggedOp['kind'], element_id: string, status: LoggedOp['status'], element: SyncElement | null) => {
    const seq = ++state.head;
    out.logged.push({ seq, op_id, kind, element_id, client_id: ctx.client_id, user_id: ctx.user_id, status, element });
    return seq;
  };
  const put = (el: SyncElement) => {
    state.elements.set(el.id, el);
    state.tombstones.delete(el.id);
    out.deletes.delete(el.id);
    out.upserts.set(el.id, el);
  };

  for (const op of ops) {
    const bad = validate(op);
    if (bad) { out.results.push({ op_id: op?.op_id ?? '', status: 'rejected', reason: bad }); continue; }
    if (state.seen.has(op.op_id)) { out.results.push({ op_id: op.op_id, status: 'noop', reason: 'duplicate' }); continue; }
    state.seen.add(op.op_id);

    const cur = state.elements.get(op.element_id);
    const dead = state.tombstones.get(op.element_id);

    if (op.kind === 'insert') {
      if (cur || dead) { out.results.push({ op_id: op.op_id, status: 'noop', reason: 'exists' }); continue; }
      const el: SyncElement = { ...op.fields, id: op.element_id, sort_key: op.sort_key, rev: state.head + 1 };
      put(el);
      out.results.push({ op_id: op.op_id, status: 'applied', seq: log(op.op_id, 'insert', el.id, 'applied', el) });
      continue;
    }

    if (op.kind === 'move') {
      if (!cur) { out.results.push({ op_id: op.op_id, status: 'noop', reason: 'deleted' }); continue; }
      const el = { ...cur, sort_key: op.sort_key, rev: state.head + 1 };
      put(el);
      out.results.push({ op_id: op.op_id, status: 'applied', seq: log(op.op_id, 'move', el.id, 'applied', el) });
      continue;
    }

    if (op.kind === 'delete') {
      if (!cur) { out.results.push({ op_id: op.op_id, status: 'noop', reason: 'deleted' }); continue; }
      if (cur.rev > op.base_rev) {
        // Someone changed it after this device last saw it. Keep their words.
        const el = mark({ ...cur, rev: state.head + 1 }, { kind: 'edited_elsewhere', client_id: ctx.client_id ?? undefined, user_id: ctx.user_id ?? undefined, at_seq: state.head + 1 });
        put(el);
        out.results.push({ op_id: op.op_id, status: 'conflict', reason: 'edited since', seq: log(op.op_id, 'delete', el.id, 'conflict', el) });
        continue;
      }
      state.elements.delete(cur.id);
      const tomb: Tombstone = { id: cur.id, rev: state.head + 1, sort_key: cur.sort_key, fields: fieldsOf(cur) };
      state.tombstones.set(cur.id, tomb);
      out.upserts.delete(cur.id);
      out.deletes.set(cur.id, tomb);
      out.results.push({ op_id: op.op_id, status: 'applied', seq: log(op.op_id, 'delete', cur.id, 'applied', null) });
      continue;
    }

    // edit
    if (!cur && !dead) { out.results.push({ op_id: op.op_id, status: 'rejected', reason: 'unknown element' }); continue; }
    const seqNext = state.head + 1;
    if (!cur && dead) {
      // Deleted elsewhere, edited here: bring it back with the edit.
      const revived = mark(
        { ...dead.fields, ...op.attrs, content: op.content ?? dead.fields.content, id: dead.id, sort_key: dead.sort_key, rev: seqNext },
        { kind: 'deleted_elsewhere', client_id: ctx.client_id ?? undefined, user_id: ctx.user_id ?? undefined, at_seq: seqNext },
      );
      put(revived);
      out.results.push({ op_id: op.op_id, status: 'conflict', reason: 'deleted elsewhere', seq: log(op.op_id, 'edit', revived.id, 'conflict', revived) });
      continue;
    }
    const el = cur!;
    let content = el.content;
    let status: OpResult['status'] = 'applied';
    let copy: SyncElement | null = null;
    if (op.content !== undefined && op.content !== el.content) {
      if (el.rev <= op.base_rev) content = op.content;
      else if (op.base_content === undefined) {
        status = 'conflict';
      } else {
        const m = merge3(op.base_content, el.content, op.content);
        if (m.clean) { content = m.text; status = 'merged'; }
        else status = 'conflict';
      }
      if (status === 'conflict') {
        copy = mark(
          { ...fieldsOf(el), ...op.attrs, content: op.content, id: ctx.newId(), sort_key: keyBetween(el.sort_key, nextKeyAfter(state, el)), rev: 0 },
          { kind: 'text', of: el.id, client_id: ctx.client_id ?? undefined, user_id: ctx.user_id ?? undefined, at_seq: seqNext },
        );
      }
    } else if (op.content !== undefined && el.rev > op.base_rev) {
      status = 'merged'; // same text on both sides
    }
    let next: SyncElement = { ...el, ...(status === 'conflict' ? {} : op.attrs), content, rev: seqNext };
    if (copy) next = mark(next, { kind: 'text', of: copy.id, client_id: ctx.client_id ?? undefined, user_id: ctx.user_id ?? undefined, at_seq: seqNext });
    put(next);
    const seq = log(op.op_id, 'edit', next.id, status, next);
    const result: OpResult = { op_id: op.op_id, status, seq };
    if (copy) {
      copy = { ...copy, rev: state.head + 1 };
      put(copy);
      log(`${op.op_id}:copy`, 'conflict_copy', copy.id, 'conflict', copy);
      result.conflict_element_id = copy.id;
    }
    out.results.push(result);
  }
  return out;
}

/** Replay log rows onto a device's local copy. What every client does after a pull. */
export function replay(elements: Map<string, SyncElement>, rows: LoggedOp[]): Map<string, SyncElement> {
  const next = new Map(elements);
  for (const r of [...rows].sort((a, b) => a.seq - b.seq)) {
    if (r.element) next.set(r.element_id, r.element);
    else next.delete(r.element_id);
  }
  return next;
}

/** Elements in script order. */
export function ordered(elements: Iterable<SyncElement>): SyncElement[] {
  return Array.from(elements).sort((a, b) => compareKeys(a.sort_key, b.sort_key) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

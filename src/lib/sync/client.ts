/**
 * Device side of the op log. The web app uses this; the Swift and Kotlin
 * clients follow the same steps (docs/sync.md).
 *
 * - Every local change is applied at once and queued as an op.
 * - The queue keeps one edit per element and remembers the text the first
 *   queued edit was based on, so the server can merge three ways.
 * - push() sends the queue and catches up from the log in one round trip.
 *   Ops stay queued until the server has answered for them, so going offline
 *   mid-push loses nothing; the server ignores op_ids it has seen.
 * - An op that is on its way to the server is never changed. A change made
 *   meanwhile becomes a new op: an edit is based on the text that was sent
 *   (so the server merges it cleanly), and a delete waits for the server's
 *   answer to learn the element's revision (base_rev -1 until then).
 */
import { keyBetween } from './keys';
import { replay, ordered } from './engine';
import type { ScriptOp, SyncElement, ElementFields, AttrFields, OpResult, LoggedOp } from './ops';

export interface SyncTransport {
  push(body: { client_id: string; ops: ScriptOp[]; since: number }): Promise<{ head: number; results: OpResult[]; ops: LoggedOp[]; more: boolean }>;
  pull(since: number): Promise<{ head: number; ops: LoggedOp[]; snapshot?: SyncElement[]; more: boolean }>;
}

/** What a device keeps between sessions (IndexedDB on web, a file on iOS/Android). */
export interface SyncSnapshot {
  head: number;
  elements: SyncElement[];
  queue: ScriptOp[];
}

export class ScriptSyncClient {
  head = 0;
  /** Confirmed server state. */
  private base = new Map<string, SyncElement>();
  queue: ScriptOp[] = [];
  private seq = 0;
  /** op_ids sent and not yet answered. */
  private inflight = new Set<string>();
  private listeners = new Set<() => void>();
  conflicts: OpResult[] = [];

  constructor(public clientId: string, private transport: SyncTransport, private newId: () => string = () => crypto.randomUUID()) {}

  load(s: SyncSnapshot) {
    this.head = s.head;
    this.base = new Map(s.elements.map((e) => [e.id, e]));
    this.queue = [...s.queue];
  }

  save(): SyncSnapshot {
    return { head: this.head, elements: Array.from(this.base.values()), queue: [...this.queue] };
  }

  onChange(fn: () => void) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  private emit() { this.listeners.forEach((f) => f()); }

  /** Server state with the local queue on top: what the editor shows. */
  elements(): SyncElement[] {
    const view = new Map(this.base);
    for (const op of this.queue) {
      const cur = view.get(op.element_id);
      if (op.kind === 'insert') view.set(op.element_id, { ...op.fields, id: op.element_id, sort_key: op.sort_key, rev: 0 });
      else if (op.kind === 'delete') view.delete(op.element_id);
      else if (cur && op.kind === 'move') view.set(cur.id, { ...cur, sort_key: op.sort_key });
      else if (cur && op.kind === 'edit') view.set(cur.id, { ...cur, ...op.attrs, content: op.content ?? cur.content });
    }
    return ordered(view.values());
  }

  /**
   * The key for a spot just after `afterId` in `els`. Two devices that inserted
   * at the same spot offline can leave equal keys (ties go by id), so the
   * upper bound is the first key strictly greater: never between equals.
   */
  private keyAfter(els: SyncElement[], afterId: string | null) {
    const i = afterId ? els.findIndex((e) => e.id === afterId) : -1;
    const lo = i >= 0 ? els[i].sort_key : null;
    const hi = els.slice(i + 1).find((e) => lo === null || e.sort_key > lo)?.sort_key ?? null;
    return keyBetween(lo, hi);
  }

  private opId() { return `${this.clientId}:${Date.now().toString(36)}:${(++this.seq).toString(36)}:${this.newId().slice(0, 8)}`; }

  /** Insert after `afterId` (null = at the start). Returns the new element id. */
  insert(afterId: string | null, fields: ElementFields, id: string = this.newId()): string {
    const key = this.keyAfter(this.elements(), afterId);
    this.queue.push({ kind: 'insert', op_id: this.opId(), element_id: id, sort_key: key, fields });
    this.emit();
    return id;
  }

  private open<K extends ScriptOp['kind']>(kind: K, id: string) {
    return this.queue.find((o) => o.kind === kind && o.element_id === id && !this.inflight.has(o.op_id)) as Extract<ScriptOp, { kind: K }> | undefined;
  }

  /** The text of the latest queued op for this element, if any carries one. */
  private queuedText(id: string): string | undefined {
    for (let i = this.queue.length - 1; i >= 0; i--) {
      const o = this.queue[i];
      if (o.element_id !== id) continue;
      if (o.kind === 'insert') return o.fields.content;
      if (o.kind === 'edit' && o.content !== undefined) return o.content;
    }
    return undefined;
  }

  edit(id: string, content?: string, attrs?: AttrFields) {
    const pendingInsert = this.open('insert', id);
    const pending = this.open('edit', id);
    if (pendingInsert) {
      // Not on the server yet: fold the edit into the insert.
      pendingInsert.fields = { ...pendingInsert.fields, ...attrs, content: content ?? pendingInsert.fields.content };
    } else if (pending) {
      if (content !== undefined) pending.content = content;
      if (attrs) pending.attrs = { ...pending.attrs, ...attrs };
    } else {
      const b = this.base.get(id);
      const sent = this.queue.some((o) => o.element_id === id && this.inflight.has(o.op_id));
      if (!b && !sent) return;
      // Based on what this device last sent, so the server's three-way merge
      // sees our own earlier text as the common ancestor.
      const baseContent = this.queuedText(id) ?? b?.content;
      this.queue.push({ kind: 'edit', op_id: this.opId(), element_id: id, base_rev: b?.rev ?? 0, base_content: baseContent, content, attrs });
    }
    this.emit();
  }

  /** Move `id` to just after `afterId` (null = to the start). */
  move(id: string, afterId: string | null) {
    const key = this.keyAfter(this.elements().filter((e) => e.id !== id), afterId);
    const pendingInsert = this.open('insert', id);
    if (pendingInsert) pendingInsert.sort_key = key;
    else {
      this.queue = this.queue.filter((o) => !(o.kind === 'move' && o.element_id === id && !this.inflight.has(o.op_id)));
      this.queue.push({ kind: 'move', op_id: this.opId(), element_id: id, sort_key: key });
    }
    this.emit();
  }

  delete(id: string) {
    const b = this.base.get(id);
    const sent = this.queue.some((o) => o.element_id === id && this.inflight.has(o.op_id));
    const localOnly = this.queue.some((o) => o.kind === 'insert' && o.element_id === id && !this.inflight.has(o.op_id));
    if (!localOnly && !b && !sent) return;
    this.queue = this.queue.filter((o) => o.element_id !== id || this.inflight.has(o.op_id));
    // An element the server is still creating gets its revision once it answers.
    if (!localOnly) this.queue.push({ kind: 'delete', op_id: this.opId(), element_id: id, base_rev: sent ? -1 : b!.rev });
    this.emit();
  }

  /**
   * The ops to send now. A delete still waiting for a revision goes once
   * nothing earlier for its element is in the same batch.
   */
  private outgoing(): ScriptOp[] {
    const out: ScriptOp[] = [];
    const touched = new Set<string>();
    for (const o of this.queue) {
      if (o.kind === 'delete' && o.base_rev < 0) {
        if (touched.has(o.element_id)) break;
        const b = this.base.get(o.element_id);
        o.base_rev = b ? b.rev : 0;
      }
      touched.add(o.element_id);
      out.push(o);
    }
    return out;
  }

  private apply(rows: LoggedOp[]) {
    const fresh = rows.filter((r) => r.seq > this.head);
    if (!fresh.length) return;
    this.base = replay(this.base, fresh);
    this.head = Math.max(this.head, ...fresh.map((r) => r.seq));
  }

  /** Send the queue and catch up. Safe to call any time; throws when offline. */
  async sync(): Promise<void> {
    if (this.head === 0 && this.base.size === 0) {
      const first = await this.transport.pull(0);
      if (first.snapshot) this.base = new Map(first.snapshot.map((e) => [e.id, e]));
      this.head = first.head;
    }
    if (this.queue.length) {
      const sent = this.outgoing();
      sent.forEach((o) => this.inflight.add(o.op_id));
      let res: Awaited<ReturnType<SyncTransport['push']>>;
      try {
        res = await this.transport.push({ client_id: this.clientId, ops: sent, since: this.head });
      } finally {
        sent.forEach((o) => this.inflight.delete(o.op_id));
      }
      this.apply(res.ops);
      const answered = new Set(res.results.map((r) => r.op_id));
      this.queue = this.queue.filter((o) => !answered.has(o.op_id));
      this.conflicts.push(...res.results.filter((r) => r.status === 'conflict' || r.status === 'rejected'));
      if (res.more) await this.catchUp();
    } else {
      await this.catchUp();
    }
    this.emit();
  }

  private async catchUp() {
    for (;;) {
      const res = await this.transport.pull(this.head);
      this.apply(res.ops);
      if (!res.more) { this.head = Math.max(this.head, res.head); break; }
    }
  }
}

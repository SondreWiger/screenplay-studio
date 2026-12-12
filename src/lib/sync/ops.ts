/**
 * The script operation log: the one sync contract for web, iOS and Android.
 *
 * A device never sends rows. It sends operations on single elements, each with
 * a unique op_id (so a retry is harmless) and the element revision it last
 * saw. The server applies them in order, gives each a per-script sequence
 * number and appends it to `script_ops`. Devices catch up by reading the log
 * from the last sequence number they have. See docs/sync.md.
 */
import type { ScriptElementType, RevisionColor } from '@/lib/types/base';

/** The fields of an element that sync. Everything else is server-owned. */
export interface ElementFields {
  element_type: ScriptElementType;
  content: string;
  scene_number?: string | null;
  is_omitted?: boolean;
  is_revised?: boolean;
  revision_color?: RevisionColor;
  metadata?: Record<string, unknown>;
}

export type AttrFields = Partial<Omit<ElementFields, 'content'>>;

interface OpBase {
  /** Unique per operation, made by the device (UUID). */
  op_id: string;
  element_id: string;
}

export type ScriptOp =
  | (OpBase & { kind: 'insert'; sort_key: string; fields: ElementFields })
  | (OpBase & {
      kind: 'edit';
      /** The element revision the device's text is based on. */
      base_rev: number;
      /** The text at base_rev. Needed for a three-way merge when the server moved on. */
      base_content?: string;
      content?: string;
      attrs?: AttrFields;
    })
  | (OpBase & { kind: 'move'; sort_key: string })
  | (OpBase & { kind: 'delete'; base_rev: number });

export type OpKind = ScriptOp['kind'];

/** What happened to an operation on the server. */
export type OpStatus =
  /** Applied as sent. */
  | 'applied'
  /** The element changed on the server too; the texts merged cleanly. */
  | 'merged'
  /** Could not merge. Both versions are kept and flagged (see `conflict`). */
  | 'conflict'
  /** Already applied (same op_id) or nothing to do. */
  | 'noop'
  /** Malformed or refused. Nothing changed. */
  | 'rejected';

/** The server's state of one element. */
export interface SyncElement extends ElementFields {
  id: string;
  sort_key: string;
  /** Sequence number of the last operation that changed this element. */
  rev: number;
}

/** A deleted element, kept so a late edit can bring its words back. */
export interface Tombstone {
  id: string;
  rev: number;
  sort_key: string;
  fields: ElementFields;
}

/** Stored on an element's metadata when sync kept two versions. */
export interface SyncConflictMark {
  kind: 'text' | 'deleted_elsewhere' | 'edited_elsewhere';
  /** The element this one is a version of. */
  of?: string;
  client_id?: string;
  user_id?: string;
  at_seq: number;
}

export interface OpResult {
  op_id: string;
  status: OpStatus;
  seq?: number;
  reason?: string;
  /** Elements created or changed because of a conflict (the kept copy). */
  conflict_element_id?: string;
}

/** One row of the log as devices read it. */
export interface LoggedOp {
  seq: number;
  op_id: string;
  kind: OpKind | 'legacy_upsert' | 'legacy_delete' | 'conflict_copy';
  element_id: string;
  client_id: string | null;
  user_id: string | null;
  status: OpStatus;
  /** The element's state after this op (null after a delete). Devices apply this, not the raw op. */
  element: SyncElement | null;
  created_at?: string;
}

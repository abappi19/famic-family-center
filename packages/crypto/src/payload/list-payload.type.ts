/**
 * Todos and expenses travel between phones as encrypted payloads (SUPABASE.md 8.14). An op is the
 * shape `POST /sync` took, plus `at`, a hybrid clock that orders field writes (higher wins, ties
 * go to the higher device id). Each payload holds at most about 40 KB of JSON; bigger batches are
 * split before sending.
 */
export type ListOp = {
  entity: string;
  rowId: string;
  action: 'upsert' | 'delete' | 'restore';
  /** The whole row on create, only the changed fields on an edit. */
  fields: Record<string, unknown>;
  at: number;
};

/** A row, the `at` of each of its fields' last write, for `list-snapshot`. */
export type ListSnapshotRow = {
  entity: string;
  rowId: string;
  fields: Record<string, unknown>;
  clocks: Record<string, number>;
};

export type ListTombstone = { entity: string; rowId: string; at: number };

/** Not part of `ChatPayload`: it has no conversation, so it has its own checker. */
export type ListPayload =
  | { kind: 'list-ops'; ops: ListOp[] }
  | {
      kind: 'list-snapshot';
      rows: ListSnapshotRow[];
      tombstones: ListTombstone[];
      /** Which chunk of the snapshot this is, so a receiver can tell when it has them all. */
      chunk?: { index: number; total: number };
    }
  | { kind: 'list-snapshot-request' };

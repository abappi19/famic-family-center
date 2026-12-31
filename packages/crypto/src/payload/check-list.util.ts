import { isString } from './check.util';
import type { ListOp, ListPayload, ListSnapshotRow, ListTombstone } from './list-payload.type';

export const MAX_LIST_OPS = 500;
export const MAX_LIST_ROWS = 500;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

const isClock = (value: unknown) => Number.isFinite(value) && (value as number) >= 0;

const isEntry = (value: Record<string, unknown>) =>
  isString(value.entity, 40) && isString(value.rowId, 100);

const isOp = (value: unknown): value is ListOp =>
  isRecord(value) &&
  isEntry(value) &&
  (value.action === 'upsert' || value.action === 'delete' || value.action === 'restore') &&
  isRecord(value.fields) &&
  isClock(value.at);

const isRow = (value: unknown): value is ListSnapshotRow =>
  isRecord(value) &&
  isEntry(value) &&
  isRecord(value.fields) &&
  isRecord(value.clocks) &&
  Object.values(value.clocks).every(isClock);

const isTombstone = (value: unknown): value is ListTombstone =>
  isRecord(value) && isEntry(value) && isClock(value.at);

const isChunk = (value: unknown) =>
  isRecord(value) &&
  Number.isInteger(value.index) &&
  Number.isInteger(value.total) &&
  (value.index as number) >= 0 &&
  (value.index as number) < (value.total as number);

/** Decrypted is not the same as trusted: true only when every field of the payload is well formed. */
export function isListPayload(value: unknown): value is ListPayload {
  if (!isRecord(value)) return false;
  switch (value.kind) {
    case 'list-ops':
      return Array.isArray(value.ops) && value.ops.length <= MAX_LIST_OPS && value.ops.every(isOp);
    case 'list-snapshot':
      return (
        Array.isArray(value.rows) &&
        value.rows.length <= MAX_LIST_ROWS &&
        value.rows.every(isRow) &&
        Array.isArray(value.tombstones) &&
        value.tombstones.length <= MAX_LIST_ROWS &&
        value.tombstones.every(isTombstone) &&
        (value.chunk === undefined || isChunk(value.chunk))
      );
    case 'list-snapshot-request':
      return true;
    default:
      return false;
  }
}

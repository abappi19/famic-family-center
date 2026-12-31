import { bigint, index, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';

/**
 * The family's change counter at the write that last touched a row. Devices pull everything above
 * the number they last saw. Set by `familyWrite` (sync-stamp.service), never by hand.
 */
export const syncVersion = () => bigint('version', { mode: 'number' }).notNull().default(0);

export type SyncEntity =
  | 'expense'
  | 'category'
  | 'budget'
  | 'recurrence'
  | 'settlement'
  | 'wallet'
  | 'todoList'
  | 'todo';

/**
 * A deleted row, so a device that had it can drop it. No foreign key: deleting a family removes
 * its rows without tombstones, and its tombstones must not stop that delete.
 */
export const syncTombstones = pgTable(
  'sync_tombstones',
  {
    familyId: uuid('family_id').notNull(),
    entity: text().notNull().$type<SyncEntity>(),
    rowId: uuid('row_id').notNull(),
    version: syncVersion(),
  },
  (table) => [index('sync_tombstones_family_version_idx').on(table.familyId, table.version)],
);

/**
 * Ops a device already pushed, so a batch sent again after a lost answer changes nothing twice.
 * Kept 30 days (retention.service): an op pushed again after longer than that applies once more.
 */
export const syncAppliedOps = pgTable(
  'sync_applied_ops',
  {
    userId: uuid('user_id').notNull(),
    opId: text('op_id').notNull(),
    appliedAt: timestamp('applied_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.opId] })],
);

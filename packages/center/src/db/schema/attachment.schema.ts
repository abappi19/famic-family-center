import { bigint, index, pgTable, primaryKey, timestamp, uuid } from 'drizzle-orm/pg-core';

import { devices } from './device.schema';
import { users } from './user.schema';

/**
 * One encrypted file on disk under `ATTACHMENTS_DIR`, named by `id`. The server never has its key,
 * which travels inside the E2E message. Deleted once every recipient device has fetched it, or
 * after 30 days.
 */
export const attachments = pgTable(
  'attachments',
  {
    id: uuid().primaryKey().defaultRandom(),
    uploaderUserId: uuid('uploader_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    size: bigint({ mode: 'number' }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('attachments_created_idx').on(table.createdAt)],
);

/** The devices allowed to fetch an attachment. `fetchedAt` is set on their first download. */
export const attachmentRecipients = pgTable(
  'attachment_recipients',
  {
    attachmentId: uuid('attachment_id')
      .notNull()
      .references(() => attachments.id, { onDelete: 'cascade' }),
    deviceId: uuid('device_id')
      .notNull()
      .references(() => devices.id, { onDelete: 'cascade' }),
    fetchedAt: timestamp('fetched_at', { withTimezone: true }),
  },
  (table) => [
    primaryKey({ columns: [table.attachmentId, table.deviceId] }),
    index('attachment_recipients_device_idx').on(table.deviceId),
  ],
);

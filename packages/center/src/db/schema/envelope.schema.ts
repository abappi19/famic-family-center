import { boolean, index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

import { devices } from './device.schema';
import { users } from './user.schema';

/**
 * One ciphertext for one recipient device. The server cannot read it and does not keep it: the row
 * is deleted when that device acknowledges it, or after seven days if it never does.
 */
export const envelopes = pgTable(
  'envelopes',
  {
    id: uuid().primaryKey().defaultRandom(),
    recipientDeviceId: uuid('recipient_device_id')
      .notNull()
      .references(() => devices.id, { onDelete: 'cascade' }),
    senderUserId: uuid('sender_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    senderDeviceId: uuid('sender_device_id')
      .notNull()
      .references(() => devices.id, { onDelete: 'cascade' }),
    ciphertext: text().notNull(),
    /** A message someone should hear about. Past the cap the others (receipts, edits) go first. */
    notify: boolean().notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('envelopes_recipient_idx').on(table.recipientDeviceId, table.createdAt),
    // Removing a device or a person deletes their sent copies.
    index('envelopes_sender_device_idx').on(table.senderDeviceId),
    index('envelopes_sender_user_idx').on(table.senderUserId),
  ],
);

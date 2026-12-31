import { pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

import { users } from './user.schema';

/**
 * The key a phone seals its Google Drive backup with, one per account. The server never sees the
 * backup and Google never sees this key, so neither can read the backup alone.
 */
export const backupKeys = pgTable('backup_keys', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  /** 32 random bytes, base64, made on the phone. */
  key: text().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

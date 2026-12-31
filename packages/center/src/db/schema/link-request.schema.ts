import { boolean, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

/**
 * A signed-out client asking to be linked by QR code. Lives two minutes, so the table stays tiny;
 * in the database rather than memory so every worker of a center sees the same request.
 */
export const linkRequests = pgTable('link_requests', {
  id: text().primaryKey(),
  /** The requester's one-off X25519 key, also shown in its QR code. */
  publicKey: text('public_key').notNull(),
  name: text().notNull(),
  platform: text({ enum: ['android', 'web'] }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  approved: boolean().notNull().default(false),
  /** `{ token, user }` sealed to `publicKey`, so only the requester can read it. */
  sealed: text(),
});

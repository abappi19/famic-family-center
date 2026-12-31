import { integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

/**
 * Fixed-window counters for the `postgres` kv driver, for runtimes whose workers share no memory
 * (sign-in, sign-up and invite limits on the edge). The Bun server keeps them in memory.
 */
export const rateLimits = pgTable('rate_limits', {
  key: text().primaryKey(),
  count: integer().notNull(),
  resetAt: timestamp('reset_at', { withTimezone: true }).notNull(),
});

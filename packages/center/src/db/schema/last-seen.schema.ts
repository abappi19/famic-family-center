import { boolean, pgTable, timestamp, uuid } from 'drizzle-orm/pg-core';

import { users } from './user.schema';

/**
 * "Last seen" for runtimes without the `/ws` socket, written by `POST /v1/presence`. `hidden` is a
 * person who turned sharing off: nobody sees their time, and they can't ask for anyone's.
 */
export const lastSeen = pgTable('last_seen', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  seenAt: timestamp('seen_at', { withTimezone: true }),
  hidden: boolean().notNull().default(false),
});

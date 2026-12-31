import { sql } from 'drizzle-orm';
import { pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

import { users } from './user.schema';

/** Why a person has no family here any more. */
export type AccessReason = 'rejected' | 'removed' | 'left' | 'family_deleted';

/**
 * The last time a person lost, or was refused, a place in a family here, so the app can say why:
 * `GET /me` reads it, and a session that was ended answers 401 with its `reason` as the code. The
 * hashes are the tokens of the sessions that ended, since the session rows are gone by then.
 */
export const accessNotices = pgTable('access_notices', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  reason: text().notNull().$type<AccessReason>(),
  familyId: uuid('family_id'),
  tokenHashes: text('token_hashes')
    .array()
    .notNull()
    .default(sql`'{}'::text[]`),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

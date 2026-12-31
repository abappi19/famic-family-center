import type { CenterSettings } from '@famic/shared';
import { integer, jsonb, pgTable, timestamp } from 'drizzle-orm/pg-core';

/**
 * The owner's settings for this center, one row (`id` 1). Holds only what the owner changed; every
 * other setting keeps its default, so a new setting never needs a data migration.
 */
export const centerSettings = pgTable('center_settings', {
  id: integer().primaryKey().default(1),
  settings: jsonb().$type<Partial<CenterSettings>>().notNull().default({}),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

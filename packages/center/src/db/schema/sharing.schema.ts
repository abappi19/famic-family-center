import { boolean, date, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';

import { families } from './family.schema';
import { users } from './user.schema';

/**
 * Read as "`userId` is the `kind` of `otherId`". Every pair is stored both ways, and `accepted` on
 * a row means its `userId` agreed. A link counts only once both rows are accepted.
 */
export type RelationshipKind = 'spouse' | 'parent' | 'child' | 'sibling' | 'other';

/**
 * What a member's device can share. `presence` (battery, charging, last seen) is the non-sensitive
 * set a spouse and parents always see. `appUsage` (App usage) is the day's totals and the per-app
 * list; `appDetail` is kept only for older apps and always follows `appUsage` (see `policyCategory`).
 * `expenses` covers expenses the sharer paid that are split
 * with nobody else; the server applies it to the expense list.
 */
export const SHARING_CATEGORIES = [
  'presence',
  'device',
  'devices',
  'location',
  'screenTime',
  'media',
  'appUsage',
  'appDetail',
  'clock',
  'focus',
  'storage',
  'activity',
  'expenses',
] as const;
export type SharingCategory = (typeof SHARING_CATEGORIES)[number];

/**
 * How a member answers a viewer's request for one category: `auto` reads and replies on its own,
 * `approval` asks the member first, `off` declines. `expenses` is server-applied, so only `auto`
 * (visible) and `off` apply to it.
 */
export const SHARING_ACCESS = ['auto', 'approval', 'off'] as const;
export type SharingAccess = (typeof SHARING_ACCESS)[number];

export const relationships = pgTable(
  'relationships',
  {
    familyId: uuid('family_id')
      .notNull()
      .references(() => families.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    otherId: uuid('other_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text().notNull().$type<RelationshipKind>(),
    /** What the proposer called `userId` (Wife, Dad); the reverse row has none. */
    label: text(),
    accepted: boolean().notNull().default(false),
  },
  (table) => [primaryKey({ columns: [table.familyId, table.userId, table.otherId] })],
);

/** Decides the age band. Once a parent sets it, only a parent changes it, in or out of a family. */
export const birthdates = pgTable('birthdates', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  birthdate: date().notNull(),
  setByParent: boolean('set_by_parent').notNull().default(false),
});

/** Only choices that differ from nothing: a missing row means the default for that relationship. */
export const sharingPolicies = pgTable(
  'sharing_policies',
  {
    sharerId: uuid('sharer_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    viewerId: uuid('viewer_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    category: text().notNull().$type<SharingCategory>(),
    access: text().notNull().$type<SharingAccess>(),
    updatedBy: uuid('updated_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.sharerId, table.viewerId, table.category] })],
);

import type { MediaRules } from '@famic/crypto';
import {
  bigint,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

import { users } from './user.schema';

/** A child sees the family chat and their own todos and expenses, nothing else. */
export type FamilyRole = 'admin' | 'member' | 'child';

export type MemberStatus = 'pending' | 'active';

export const families = pgTable('families', {
  id: uuid().primaryKey().defaultRandom(),
  name: varchar({ length: 80 }).notNull(),
  /** ISO 4217. Every expense in the family is in this currency. */
  currency: varchar({ length: 3 }).notNull().default('USD'),
  /** What an admin turned off for everyone, and the file size limit. Empty means all allowed. */
  mediaRules: jsonb('media_rules').$type<MediaRules>().notNull().default({}),
  /** The last change number handed out to a synced row of this family (sync-stamp.service). */
  version: bigint({ mode: 'number' }).notNull().default(0),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const familyMembers = pgTable(
  'family_members',
  {
    familyId: uuid('family_id')
      .notNull()
      .references(() => families.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text().notNull().$type<FamilyRole>().default('member'),
    /**
     * Joining by invite makes a pending member. Until an admin approves, they see nothing of the
     * family and nobody encrypts for their devices.
     */
    status: text().notNull().$type<MemberStatus>().default('active'),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.familyId, table.userId] }),
    // One family per person, pending or active: the app acts in a single family.
    uniqueIndex('family_members_user_idx').on(table.userId),
  ],
);

/** Single use: accepting marks it used. Expires after seven days, and an admin can revoke it. */
export const familyInvites = pgTable('family_invites', {
  code: varchar({ length: 16 }).primaryKey(),
  familyId: uuid('family_id')
    .notNull()
    .references(() => families.id, { onDelete: 'cascade' }),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  /** Set when somebody accepts it; the row stays until it expires, so a reused link reads "used". */
  usedAt: timestamp('used_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  /** Locked to this Google-verified email (lowercase): only that account can use it, and joins at once. */
  email: varchar({ length: 254 }),
  /**
   * A claim code: gives this member, who has no Google account yet, the first Google account that
   * signs in with it. Made by the deploy CLI for members who joined with a password.
   */
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
});

export type Family = typeof families.$inferSelect;

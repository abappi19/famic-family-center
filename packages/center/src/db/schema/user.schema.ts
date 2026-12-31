import { boolean, integer, pgTable, text, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: uuid().primaryKey().defaultRandom(),
  /** Stored lowercase, so sign-in does not depend on how somebody typed it. */
  username: varchar({ length: 32 }).notNull().unique(),
  fullName: varchar('full_name', { length: 124 }).notNull(),
  /** An index into the app's bundled avatar set, not a URL. */
  avatar: integer().notNull().default(0),
  /** The uploaded photo's file name (sha256 of the stored WebP). Null shows the preset `avatar`. */
  avatarHash: varchar('avatar_hash', { length: 64 }),
  passwordHash: text('password_hash').notNull(),
  /** E.164, set only once Firebase proved the user received an SMS on it. Shown to the family. */
  phone: varchar({ length: 16 }).unique(),
  phoneVerifiedAt: timestamp('phone_verified_at', { withTimezone: true }),
  /** The Google account's `sub`, for members who sign in with Google. How they are found again. */
  googleSub: varchar('google_sub', { length: 255 }).unique(),
  /**
   * The Google account's verified email, lowercase. Shown only to its owner; matched only against
   * an invite locked to it, never to find an account.
   */
  email: varchar({ length: 254 }).unique(),
  emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
  /** What the person set themselves to, shown as a dot on their face. Null is available. */
  availability: varchar({ length: 8 }).$type<'busy' | 'away'>(),
  /** The privacy policy and terms version this person (or their parent) accepted. Null until then. */
  policyVersion: varchar('policy_version', { length: 16 }),
  policyAcceptedAt: timestamp('policy_accepted_at', { withTimezone: true }),
  /** The parent who accepted for a minor; null when the person accepted for themselves. */
  policyAcceptedBy: uuid('policy_accepted_by'),
  /** Said at sign-up they are under 18, so only a parent can accept the terms for them. */
  declaredMinor: boolean('declared_minor').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export type User = typeof users.$inferSelect;

import { integer, pgTable, text, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';

/** The center's operator, one row (`id` 1). Its existence is what "claimed" means. */
export const centerOperator = pgTable('center_operator', {
  id: integer().primaryKey().default(1),
  passwordHash: text('password_hash').notNull(),
  claimedAt: timestamp('claimed_at', { withTimezone: true }).notNull().defaultNow(),
  /** Last time famic-api accepted this center's registration (push gateway or slug). */
  registeredAt: timestamp('registered_at', { withTimezone: true }),
});

/** Admin panel sign-ins. Only the token's SHA-256 is stored. */
export const operatorSessions = pgTable('operator_sessions', {
  tokenHash: varchar('token_hash', { length: 64 }).primaryKey(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Every admin write and sign-in attempt, newest read first by the panel. */
export const adminAudit = pgTable('admin_audit', {
  id: uuid().primaryKey().defaultRandom(),
  action: varchar({ length: 40 }).notNull(),
  detail: text(),
  at: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

/**
 * The center's one family, reserved by the operator before anyone has an account (one row, `id` 1).
 * Whoever redeems the code creates the family with `familyId` and becomes its admin.
 */
export const ownerInvite = pgTable('owner_invite', {
  id: integer().primaryKey().default(1),
  code: varchar({ length: 16 }).notNull().unique(),
  familyId: uuid('family_id').notNull().defaultRandom(),
  name: varchar({ length: 80 }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

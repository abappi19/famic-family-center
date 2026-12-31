import {
  type AnyPgColumn,
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

import { families } from './family.schema';
import { syncVersion } from './sync.schema';
import { users } from './user.schema';

export const expenseCategories = pgTable('expense_categories', {
  id: uuid().primaryKey().defaultRandom(),
  familyId: uuid('family_id')
    .notNull()
    .references(() => families.id, { onDelete: 'cascade' }),
  version: syncVersion(),
  name: varchar({ length: 40 }).notNull(),
  emoji: varchar({ length: 16 }).notNull().default('🧾'),
  /** Which entries it is offered for: `out` spending (and transfers), `in` income. */
  kind: text().notNull().$type<'out' | 'in'>().default('out'),
  /** `#rrggbb`, or null for the theme's own. */
  color: varchar({ length: 9 }),
  /** Hidden from pickers; entries keep it. */
  archivedAt: timestamp('archived_at', { withTimezone: true }),
  /** A sub-category's group (one level deep); reports can roll it up into the parent. */
  parentId: uuid('parent_id').references((): AnyPgColumn => expenseCategories.id, {
    onDelete: 'set null',
  }),
  /** Where it sits in pickers; ties fall back to the name. */
  sortOrder: integer('sort_order').notNull().default(0),
});

export type WalletKind = 'cash' | 'bank' | 'mobile' | 'card' | 'savings';

/**
 * Where money is kept: cash, a bank account, a mobile wallet. Family wallets are seen by everyone;
 * one with an `ownerId` only by that person. Entries with no wallet count in the family's oldest
 * family wallet, so older apps' entries and those from before wallets have a home.
 */
export const wallets = pgTable('wallets', {
  id: uuid().primaryKey().defaultRandom(),
  familyId: uuid('family_id')
    .notNull()
    .references(() => families.id, { onDelete: 'cascade' }),
  version: syncVersion(),
  name: varchar({ length: 40 }).notNull(),
  emoji: varchar({ length: 16 }).notNull().default('👛'),
  /** In the family currency, minor units. */
  openingCents: bigint('opening_cents', { mode: 'number' }).notNull().default(0),
  ownerId: uuid('owner_id').references(() => users.id, { onDelete: 'cascade' }),
  archivedAt: timestamp('archived_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  kind: text().notNull().$type<WalletKind>().default('cash'),
  /** A card's limit, in the family currency; its balance runs below zero as it is used. */
  creditLimitCents: bigint('credit_limit_cents', { mode: 'number' }),
});

export type RecurrenceInterval = 'daily' | 'weekly' | 'monthly' | 'yearly';

/**
 * Which way the money went. `out` is spending, `in` is income received by `paidBy`, and
 * `transfer` is money from `paidBy` to the one person in its shares, which family totals ignore.
 */
export type ExpenseDirection = 'out' | 'in' | 'transfer';

const direction = () => text().notNull().$type<ExpenseDirection>().default('out');

export const expenseRecurrences = pgTable('expense_recurrences', {
  id: uuid().primaryKey().defaultRandom(),
  familyId: uuid('family_id')
    .notNull()
    .references(() => families.id, { onDelete: 'cascade' }),
  version: syncVersion(),
  description: varchar({ length: 200 }).notNull(),
  amountCents: bigint('amount_cents', { mode: 'number' }).notNull(),
  currency: varchar({ length: 3 }).notNull(),
  rate: numeric({ precision: 18, scale: 8 }).notNull().default('1'),
  categoryId: uuid('category_id').references(() => expenseCategories.id, {
    onDelete: 'set null',
  }),
  paidBy: uuid('paid_by')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  note: text(),
  split: jsonb().notNull(),
  direction: direction(),
  interval: text().notNull().$type<RecurrenceInterval>(),
  nextDueAt: timestamp('next_due_at', { withTimezone: true }).notNull(),
  endsAt: timestamp('ends_at', { withTimezone: true }),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  /** Every `every` intervals: 2 with `weekly` is every other week. */
  every: integer().notNull().default(1),
  walletId: uuid('wallet_id').references(() => wallets.id, { onDelete: 'set null' }),
  /** A bill to confirm: the server does not add it, the app reminds and adds it once confirmed. */
  confirm: boolean().notNull().default(false),
});

/** One category's part of an entry split across categories, in the entry's currency. */
export type ExpensePart = { categoryId: string; amountCents: number };

/**
 * Money is integer minor units (cents), never a float. `amountCents` is in the expense's own
 * currency; `baseAmountCents` is the same amount in the family currency at `rate`.
 */
export const expenses = pgTable(
  'expenses',
  {
    id: uuid().primaryKey().defaultRandom(),
    familyId: uuid('family_id')
      .notNull()
      .references(() => families.id, { onDelete: 'cascade' }),
    version: syncVersion(),
    categoryId: uuid('category_id').references(() => expenseCategories.id, {
      onDelete: 'set null',
    }),
    description: varchar({ length: 200 }).notNull(),
    amountCents: bigint('amount_cents', { mode: 'number' }).notNull(),
    currency: varchar({ length: 3 }).notNull(),
    rate: numeric({ precision: 18, scale: 8 }).notNull().default('1'),
    baseAmountCents: bigint('base_amount_cents', { mode: 'number' }).notNull(),
    direction: direction(),
    walletId: uuid('wallet_id').references(() => wallets.id, { onDelete: 'set null' }),
    /** A transfer's destination wallet; null for a transfer that stays in `walletId`. */
    toWalletId: uuid('to_wallet_id').references(() => wallets.id, { onDelete: 'set null' }),
    recurrenceId: uuid('recurrence_id').references(() => expenseRecurrences.id, {
      onDelete: 'set null',
    }),
    paidBy: uuid('paid_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    spentAt: timestamp('spent_at', { withTimezone: true }).notNull(),
    note: text(),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    /** Free tags ("trip", "Eid"), lower-cased. */
    labels: jsonb().$type<string[]>().notNull().default([]),
    /**
     * Split across categories; the parts add up to `amountCents`, and `categoryId` is the biggest
     * part's, so an older app still shows one. Null for an entry in one category.
     */
    parts: jsonb().$type<ExpensePart[]>(),
  },
  (table) => [index('expenses_family_spent_idx').on(table.familyId, table.spentAt)],
);

/** Who an expense was for, and each person's part of it. The parts add up to the amount. */
export const expenseShares = pgTable(
  'expense_shares',
  {
    expenseId: uuid('expense_id')
      .notNull()
      .references(() => expenses.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    amountCents: bigint('amount_cents', { mode: 'number' }).notNull(),
    baseAmountCents: bigint('base_amount_cents', { mode: 'number' }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.expenseId, table.userId] })],
);

/** Neither a category nor a person: the family's overall monthly budget. */
export const expenseBudgets = pgTable('expense_budgets', {
  id: uuid().primaryKey().defaultRandom(),
  familyId: uuid('family_id')
    .notNull()
    .references(() => families.id, { onDelete: 'cascade' }),
  version: syncVersion(),
  categoryId: uuid('category_id').references(() => expenseCategories.id, {
    onDelete: 'cascade',
  }),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
  limitCents: bigint('limit_cents', { mode: 'number' }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  /** Last month's unused part (or overspend) moves into this month's limit. */
  rollover: boolean().notNull().default(false),
});

export const expenseSettlements = pgTable('expense_settlements', {
  id: uuid().primaryKey().defaultRandom(),
  familyId: uuid('family_id')
    .notNull()
    .references(() => families.id, { onDelete: 'cascade' }),
  version: syncVersion(),
  fromUser: uuid('from_user')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  toUser: uuid('to_user')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  amountCents: bigint('amount_cents', { mode: 'number' }).notNull(),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export type Expense = typeof expenses.$inferSelect;

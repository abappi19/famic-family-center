import type { TodoRepeat } from '@famic/shared';
import {
  bigint,
  boolean,
  doublePrecision,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

import { expenses } from './expense.schema';

import { families } from './family.schema';
import { syncVersion } from './sync.schema';
import { users } from './user.schema';

export type TodoKind = 'buy' | 'treat' | 'money' | 'task' | 'order';

/** `priceCents`: an item's known or expected price, on an order list. */
export type TodoStep = { id: string; title: string; done: boolean; priceCents?: number };

/** A list with no owner is shared with the family; a list with one is that person's alone. */
export const todoLists = pgTable('todo_lists', {
  id: uuid().primaryKey().defaultRandom(),
  familyId: uuid('family_id')
    .notNull()
    .references(() => families.id, { onDelete: 'cascade' }),
  version: syncVersion(),
  ownerId: uuid('owner_id').references(() => users.id, { onDelete: 'cascade' }),
  name: varchar({ length: 80 }).notNull(),
  kind: text().notNull().$type<'todo' | 'shopping'>().default('todo'),
  /** The folder it sits in on the Todos screen; null for none. Lists with the same name share one. */
  groupName: varchar('group_name', { length: 40 }),
  /** A colour key from the app's list palette; null for the app accent. */
  color: varchar({ length: 16 }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const todos = pgTable(
  'todos',
  {
    id: uuid().primaryKey().defaultRandom(),
    listId: uuid('list_id')
      .notNull()
      .references(() => todoLists.id, { onDelete: 'cascade' }),
    version: syncVersion(),
    title: varchar({ length: 200 }).notNull(),
    note: text(),
    assigneeId: uuid('assignee_id').references(() => users.id, { onDelete: 'set null' }),
    dueAt: timestamp('due_at', { withTimezone: true }),
    remindAt: timestamp('remind_at', { withTimezone: true }),
    assignedAt: timestamp('assigned_at', { withTimezone: true }),
    doneAt: timestamp('done_at', { withTimezone: true }),
    doneBy: uuid('done_by').references(() => users.id, { onDelete: 'set null' }),
    /** When ticked, the next copy is made with the due date moved on. */
    repeat: text().$type<TodoRepeat>(),
    /** Asked of someone from a chat: buy something, a treat, money, a favour, or an order list. Null for a plain todo. */
    kind: text().$type<TodoKind>(),
    /** What a money request asks for, or a purchase's known or expected price, in family-currency cents. */
    amountCents: bigint('amount_cents', { mode: 'number' }),
    /** What finishing it recorded: the cost of a purchase, or the transfer that paid a money request. */
    expenseId: uuid('expense_id').references(() => expenses.id, { onDelete: 'set null' }),
    declinedAt: timestamp('declined_at', { withTimezone: true }),
    important: boolean().notNull().default(false),
    /** The local day (`YYYY-MM-DD`) someone put it in their My Day; it drops out the next day by itself. */
    myDayOn: varchar('my_day_on', { length: 10 }),
    /** Whose My Day it is in: the last person who added it. */
    myDayBy: uuid('my_day_by').references(() => users.id, { onDelete: 'set null' }),
    steps: jsonb().$type<TodoStep[]>(),
    /** Its place when the list is in its own order; null sorts after the placed ones, oldest first. */
    position: doublePrecision(),
    /** When the one asked said they are on it. */
    startedAt: timestamp('started_at', { withTimezone: true }),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('todos_list_idx').on(table.listId)],
);

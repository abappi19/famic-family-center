import { and, eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';

import { app } from './app.fixture';
import { db } from '../db/client';
import {
  expenseRecurrences,
  expenses,
  families,
  type SyncEntity,
  syncTombstones,
} from '../db/schema';
import { call } from './api.fixture';
import { makeFamily } from './family.fixture';

type Ctx = { familyId: string; token: string; me: string; other: string };

let c: Ctx;
const base = () => `/families/${c.familyId}`;

const expense = (over = {}) => ({
  description: 'Groceries',
  amountCents: 1000,
  currency: 'USD',
  paidBy: c.me,
  spentAt: new Date().toISOString(),
  split: [{ userId: c.me }, { userId: c.other }],
  ...over,
});

async function post(path: string, body: unknown) {
  const res = await call('POST', `${base()}${path}`, { token: c.token, body });
  expect(res.status).toBe(200);
  return res.body;
}

const makeExpense = async () => (await post('/expenses', expense())).expense.id as string;
const makeCategory = async () =>
  (await post('/expenses/categories', { name: 'Pets' })).category.id as string;
const makeRecurrence = async () =>
  (await post('/expenses/recurrences', { ...expense(), interval: 'monthly' })).recurrence
    .id as string;
const makeSettlement = async () =>
  (await post('/expenses/settlements', { fromUser: c.other, toUser: c.me, amountCents: 100 }))
    .settlement.id as string;
const makeList = async () =>
  (await post('/todos/lists', { name: 'Home', personal: false })).list.id as string;
async function makeTodo(listId?: string, done = false) {
  const todo = await post('/todos', { listId: listId ?? (await makeList()), title: 'Bins' });
  if (done)
    await call('PATCH', `${base()}/todos/${todo.todo.id}`, { token: c.token, body: { done } });
  return todo.todo.id as string;
}
async function makeBudget() {
  const res = await call('PUT', `${base()}/expenses/budgets`, {
    token: c.token,
    body: { userId: c.other, limitCents: 5000 },
  });
  return res.body.budget.id as string;
}

type Write = {
  make?: () => Promise<string>;
  path: (id: string) => string;
  body?: (id: string) => unknown;
  tombstone?: SyncEntity;
};

/**
 * One entry per mutating route that touches a row devices sync. A new route under expenses or
 * todos fails the first test until it is added here, and the second then checks it stamps.
 */
const WRITES: Record<string, Write> = {
  'POST /families/:id/expenses/': { path: () => '/expenses', body: () => expense() },
  'PUT /families/:id/expenses/:expenseId': {
    make: makeExpense,
    path: (id) => `/expenses/${id}`,
    body: () => expense({ amountCents: 2000 }),
  },
  'DELETE /families/:id/expenses/:expenseId': {
    make: makeExpense,
    path: (id) => `/expenses/${id}`,
    tombstone: 'expense',
  },
  'POST /families/:id/expenses/categories': {
    path: () => '/expenses/categories',
    body: () => ({ name: 'Garden' }),
  },
  'PATCH /families/:id/expenses/categories/:categoryId': {
    make: makeCategory,
    path: (id) => `/expenses/categories/${id}`,
    body: () => ({ name: 'Kids' }),
  },
  'DELETE /families/:id/expenses/categories/:categoryId': {
    make: makeCategory,
    path: (id) => `/expenses/categories/${id}`,
    tombstone: 'category',
  },
  'PUT /families/:id/expenses/budgets/': {
    path: () => '/expenses/budgets',
    body: () => ({ userId: c.me, limitCents: 9000 }),
  },
  'DELETE /families/:id/expenses/budgets/:budgetId': {
    make: makeBudget,
    path: (id) => `/expenses/budgets/${id}`,
    tombstone: 'budget',
  },
  'POST /families/:id/expenses/recurrences/': {
    path: () => '/expenses/recurrences',
    body: () => ({ ...expense(), interval: 'weekly' }),
  },
  'PUT /families/:id/expenses/recurrences/:recurrenceId': {
    make: makeRecurrence,
    path: (id) => `/expenses/recurrences/${id}`,
    body: () => ({ ...expense(), interval: 'yearly' }),
  },
  'DELETE /families/:id/expenses/recurrences/:recurrenceId': {
    make: makeRecurrence,
    path: (id) => `/expenses/recurrences/${id}`,
    tombstone: 'recurrence',
  },
  'POST /families/:id/expenses/settlements/': {
    path: () => '/expenses/settlements',
    body: () => ({ fromUser: c.other, toUser: c.me, amountCents: 300 }),
  },
  'DELETE /families/:id/expenses/settlements/:settlementId': {
    make: makeSettlement,
    path: (id) => `/expenses/settlements/${id}`,
    tombstone: 'settlement',
  },
  'POST /families/:id/todos/lists': {
    path: () => '/todos/lists',
    body: () => ({ name: 'Shop', personal: false, kind: 'shopping' }),
  },
  'PATCH /families/:id/todos/lists/:listId': {
    make: makeList,
    path: (id) => `/todos/lists/${id}`,
    body: () => ({ name: 'Garage' }),
  },
  'DELETE /families/:id/todos/lists/:listId/completed': {
    make: async () => {
      const listId = await makeList();
      await makeTodo(listId, true);
      return listId;
    },
    path: (id) => `/todos/lists/${id}/completed`,
    tombstone: 'todo',
  },
  'DELETE /families/:id/todos/lists/:listId': {
    make: makeList,
    path: (id) => `/todos/lists/${id}`,
    tombstone: 'todoList',
  },
  'POST /families/:id/todos/': {
    make: makeList,
    path: () => '/todos',
    body: (listId) => ({ listId, title: 'Milk' }),
  },
  'PATCH /families/:id/todos/:todoId': {
    make: () => makeTodo(),
    path: (id) => `/todos/${id}`,
    body: () => ({ done: true }),
  },
  'DELETE /families/:id/todos/:todoId': {
    make: () => makeTodo(),
    path: (id) => `/todos/${id}`,
    tombstone: 'todo',
  },
};

async function familyVersion() {
  const [row] = await db
    .select({ version: families.version })
    .from(families)
    .where(eq(families.id, c.familyId));
  return row!.version;
}

const tombstonesAt = (version: number, entity: SyncEntity) =>
  db
    .select()
    .from(syncTombstones)
    .where(
      and(
        eq(syncTombstones.familyId, c.familyId),
        eq(syncTombstones.entity, entity),
        eq(syncTombstones.version, version),
      ),
    );

beforeAll(async () => {
  const { familyId, members } = await makeFamily(2);
  c = {
    familyId,
    token: members[0]!.token,
    me: members[0]!.user.id,
    other: members[1]!.user.id,
  };
});

describe('every synced write moves the family version', () => {
  it('has an entry for every mutating expense and todo route', () => {
    const routes = app.routes
      .filter((r) => r.method !== 'GET' && /^\/families\/:id\/(expenses|todos)\b/.test(r.path))
      .map((r) => `${r.method} ${r.path}`);
    expect(routes.toSorted()).toEqual(Object.keys(WRITES).toSorted());
  });

  it.each(Object.entries(WRITES))('%s', async (key, write) => {
    const method = key.split(' ')[0]!;
    const id = (await write.make?.()) ?? '';
    const before = await familyVersion();

    const res = await call(method, `${base()}${write.path(id)}`, {
      token: c.token,
      body: write.body?.(id),
    });
    expect(res.status).toBeLessThan(300);

    const after = await familyVersion();
    expect(after).toBeGreaterThan(before);
    if (write.tombstone) expect(await tombstonesAt(after, write.tombstone)).not.toHaveLength(0);
  });
});

describe('writes the foreign keys would do silently', () => {
  it('tombstones the todos of a deleted list', async () => {
    const listId = await makeList();
    const todoId = await makeTodo(listId);
    await call('DELETE', `${base()}/todos/lists/${listId}`, { token: c.token });
    const rows = await tombstonesAt(await familyVersion(), 'todo');
    expect(rows.map((r) => r.rowId)).toContain(todoId);
  });

  it('stamps the expenses and rules a deleted category is cleared from', async () => {
    const categoryId = await makeCategory();
    const expenseId = (await post('/expenses', expense({ categoryId }))).expense.id as string;
    const ruleId = (
      await post('/expenses/recurrences', { ...expense({ categoryId }), interval: 'monthly' })
    ).recurrence.id as string;
    await call('DELETE', `${base()}/expenses/categories/${categoryId}`, { token: c.token });
    const version = await familyVersion();
    const [e] = await db.select().from(expenses).where(eq(expenses.id, expenseId));
    const [r] = await db.select().from(expenseRecurrences).where(eq(expenseRecurrences.id, ruleId));
    expect(e).toMatchObject({ categoryId: null, version });
    expect(r).toMatchObject({ categoryId: null, version });
  });

  it('stamps the expenses a due recurrence adds, and nothing when none is due', async () => {
    const day = 24 * 3600 * 1000;
    const rule = await post('/expenses/recurrences', {
      ...expense({ spentAt: new Date(Date.now() - 3 * day).toISOString() }),
      interval: 'weekly',
    });
    await call('GET', `${base()}/expenses`, { token: c.token });
    const version = await familyVersion();
    const added = await db
      .select()
      .from(expenses)
      .where(eq(expenses.recurrenceId, rule.recurrence.id));
    expect(added.map((e) => e.version)).toEqual([version]);

    await call('GET', `${base()}/expenses`, { token: c.token });
    expect(await familyVersion()).toBe(version);
  });

  it('gives concurrent writes in one family different versions', async () => {
    const ids = await Promise.all([makeExpense(), makeExpense(), makeExpense()]);
    const rows = await Promise.all(
      ids.map((id) => db.select().from(expenses).where(eq(expenses.id, id))),
    );
    expect(new Set(rows.map(([row]) => row!.version)).size).toBe(3);
  });
});

import { randomUUID } from 'node:crypto';

import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { db } from '../db/client';
import { expenseBudgets, expenseShares, expenses, familyMembers, todos } from '../db/schema';
import { APPLIED_OP_TTL_MS, purgeOldAppliedOps } from '../services/retention.service';
import { call, type signUp } from './api.fixture';
import { makeFamily } from './family.fixture';

type Member = Awaited<ReturnType<typeof signUp>>;
type Op = { entity: string; action?: string; rowId: string; fields?: object };

let opCount = 0;
const op = (o: Op) => ({ id: `op-${++opCount}`, action: 'upsert', ...o });

async function push(familyId: string, who: Member, ...ops: ReturnType<typeof op>[]) {
  const res = await call('POST', `/families/${familyId}/sync`, { token: who.token, body: { ops } });
  expect(res.status).toBe(200);
  return res.body.results.map((r: { status: string }) => r.status) as string[];
}

const expenseFields = (paidBy: Member, split: Member[], over = {}) => ({
  description: 'Groceries',
  amountCents: 1000,
  currency: 'USD',
  paidBy: paidBy.user.id,
  spentAt: new Date().toISOString(),
  split: split.map((m) => ({ userId: m.user.id })),
  ...over,
});

async function family(count = 2) {
  const { familyId, members } = await makeFamily(count);
  return { familyId, members: members as Member[] };
}

async function listAndTodo(familyId: string, who: Member) {
  const listId = randomUUID();
  const todoId = randomUUID();
  await push(
    familyId,
    who,
    op({ entity: 'todoList', rowId: listId, fields: { name: 'Home', personal: false } }),
    op({ entity: 'todo', rowId: todoId, fields: { listId, title: 'Bins' } }),
  );
  return { listId, todoId };
}

const todoRow = async (id: string) => (await db.select().from(todos).where(eq(todos.id, id)))[0];

describe('pushing ops', () => {
  it('creates a row with the id the device gave it', async () => {
    const { familyId, members } = await family();
    const [a, b] = members as [Member, Member];
    const rowId = randomUUID();
    const results = await push(
      familyId,
      a,
      op({ entity: 'expense', rowId, fields: expenseFields(a, [a, b]) }),
    );
    expect(results).toEqual(['applied']);
    const feed = await call('GET', `/families/${familyId}/sync`, { token: b.token });
    expect(feed.body.changes.expense.map((e: { id: string }) => e.id)).toEqual([rowId]);
  });

  it('applies the same op once, however often it is sent', async () => {
    const { familyId, members } = await family();
    const [a] = members as [Member];
    const { todoId } = await listAndTodo(familyId, a);
    const same = op({ entity: 'todo', rowId: todoId, fields: { title: 'Bins out' } });
    expect(await push(familyId, a, same)).toEqual(['applied']);
    const after = await todoRow(todoId);
    expect(await push(familyId, a, same)).toEqual(['duplicate']);
    expect((await todoRow(todoId))!.version).toBe(after!.version);
  });

  it('keeps both people’s edits to different fields, and the later one for the same field', async () => {
    const { familyId, members } = await family();
    const [a, b] = members as [Member, Member];
    const { todoId } = await listAndTodo(familyId, a);

    await push(familyId, a, op({ entity: 'todo', rowId: todoId, fields: { title: 'From a' } }));
    await push(familyId, b, op({ entity: 'todo', rowId: todoId, fields: { note: 'From b' } }));
    expect(await todoRow(todoId)).toMatchObject({ title: 'From a', note: 'From b' });

    await push(familyId, b, op({ entity: 'todo', rowId: todoId, fields: { title: 'Later' } }));
    expect(await todoRow(todoId)).toMatchObject({ title: 'Later', note: 'From b' });
  });

  it('lays a partial expense edit over the row, keeping a custom split', async () => {
    const { familyId, members } = await family();
    const [a, b] = members as [Member, Member];
    const rowId = randomUUID();
    const split = [
      { userId: a.user.id, amountCents: 700 },
      { userId: b.user.id, amountCents: 300 },
    ];
    await push(
      familyId,
      a,
      op({ entity: 'expense', rowId, fields: { ...expenseFields(a, []), split } }),
    );
    expect(
      await push(familyId, a, op({ entity: 'expense', rowId, fields: { description: 'Milk' } })),
    ).toEqual(['applied']);
    const [row] = await db.select().from(expenses).where(eq(expenses.id, rowId));
    expect(row!.description).toBe('Milk');
    const shares = await db.select().from(expenseShares).where(eq(expenseShares.expenseId, rowId));
    expect(shares.map((s) => s.amountCents).toSorted()).toEqual([300, 700]);
  });

  it('leaves a deleted row deleted, even for an edit or a restore', async () => {
    const { familyId, members } = await family();
    const [a, b] = members as [Member, Member];
    const { todoId } = await listAndTodo(familyId, a);
    await push(familyId, a, op({ entity: 'todo', action: 'delete', rowId: todoId }));
    expect(
      await push(
        familyId,
        b,
        op({ entity: 'todo', rowId: todoId, fields: { title: 'Too late' } }),
        op({ entity: 'todo', action: 'restore', rowId: todoId, fields: { title: 'Back' } }),
      ),
    ).toEqual(['gone', 'gone']);
    expect(await todoRow(todoId)).toBeUndefined();
  });

  it('restores a row the server never had, and leaves one it has alone', async () => {
    const { familyId, members } = await family();
    const [a] = members as [Member];
    const { listId, todoId } = await listAndTodo(familyId, a);
    const lost = randomUUID();
    expect(
      await push(
        familyId,
        a,
        op({ entity: 'todo', action: 'restore', rowId: todoId, fields: { listId, title: 'Old' } }),
        op({ entity: 'todo', action: 'restore', rowId: lost, fields: { listId, title: 'Lost' } }),
      ),
    ).toEqual(['applied', 'applied']);
    expect((await todoRow(todoId))!.title).toBe('Bins');
    expect((await todoRow(lost))!.title).toBe('Lost');
  });

  it('refuses what the member may not do and still applies the rest', async () => {
    const { familyId, members } = await family(2);
    const [a, child] = members as [Member, Member];
    await db
      .update(familyMembers)
      .set({ role: 'child' })
      .where(eq(familyMembers.userId, child.user.id));
    const listId = randomUUID();
    const res = await call('POST', `/families/${familyId}/sync`, {
      token: child.token,
      body: {
        ops: [
          op({ entity: 'expense', rowId: randomUUID(), fields: expenseFields(a, [a]) }),
          op({ entity: 'todoList', rowId: listId, fields: { name: 'Shared', personal: false } }),
          op({ entity: 'todo', rowId: randomUUID(), fields: { listId, title: 'In it' } }),
          op({
            entity: 'todoList',
            rowId: randomUUID(),
            fields: { name: 'Mine', personal: true },
          }),
        ],
      },
    });
    expect(res.body.results.map((r: { status: string }) => r.status)).toEqual([
      'rejected',
      'rejected',
      'rejected',
      'applied',
    ]);
    expect(res.body.results[0].error).toMatch(/child/i);
  });

  it('refuses a create that lacks what its service needs', async () => {
    const { familyId, members } = await family(1);
    const [a] = members as [Member];
    expect(
      await push(
        familyId,
        a,
        op({ entity: 'expense', rowId: randomUUID(), fields: { description: 'x' } }),
      ),
    ).toEqual(['rejected']);
  });

  it('makes no copy of a ticked repeating todo, which the device made itself', async () => {
    const { familyId, members } = await family(1);
    const [a] = members as [Member];
    const listId = randomUUID();
    const todoId = randomUUID();
    await push(
      familyId,
      a,
      op({ entity: 'todoList', rowId: listId, fields: { name: 'Home', personal: false } }),
      op({ entity: 'todo', rowId: todoId, fields: { listId, title: 'Bins', repeat: 'weekly' } }),
      op({ entity: 'todo', rowId: todoId, fields: { done: true } }),
    );
    expect(await db.select().from(todos).where(eq(todos.listId, listId))).toHaveLength(1);
  });

  it('keeps one budget per person when two devices make it offline', async () => {
    const { familyId, members } = await family(2);
    const [a, b] = members as [Member, Member];
    const fields = (limitCents: number) => ({ userId: b.user.id, limitCents });
    await push(familyId, a, op({ entity: 'budget', rowId: randomUUID(), fields: fields(100) }));
    await push(familyId, a, op({ entity: 'budget', rowId: randomUUID(), fields: fields(200) }));
    const rows = await db
      .select()
      .from(expenseBudgets)
      .where(eq(expenseBudgets.familyId, familyId));
    expect(rows.map((r) => r.limitCents)).toEqual([200]);
  });

  it('forgets applied op ids after 30 days', async () => {
    const { familyId, members } = await family(1);
    const [a] = members as [Member];
    await listAndTodo(familyId, a);
    expect(await purgeOldAppliedOps()).toBe(0);
    expect(await purgeOldAppliedOps(Date.now() + APPLIED_OP_TTL_MS + 1000)).toBeGreaterThan(0);
  });
});

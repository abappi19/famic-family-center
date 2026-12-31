import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { db } from '../db/client';
import { familyMembers } from '../db/schema';
import { call, type signUp } from './api.fixture';
import { makeFamily } from './family.fixture';
import { policy, sharingFamily } from './sharing.fixture';

type Member = Awaited<ReturnType<typeof signUp>>;

const expense = (paidBy: Member, split: Member[], over = {}) => ({
  description: 'Groceries',
  amountCents: 1000,
  currency: 'USD',
  paidBy: paidBy.user.id,
  spentAt: new Date().toISOString(),
  split: split.map((m) => ({ userId: m.user.id })),
  ...over,
});

const pull = async (familyId: string, who: Member, cursor = 0, scope?: string) => {
  const query = `cursor=${cursor}${scope ? `&scope=${scope}` : ''}`;
  const res = await call('GET', `/families/${familyId}/sync?${query}`, { token: who.token });
  expect(res.status).toBe(200);
  return res.body;
};

const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

describe('the change feed', () => {
  it('sends what changed after the cursor, and nothing twice', async () => {
    const { familyId, members } = await makeFamily(2);
    const [a, b] = members as [Member, Member];
    const base = `/families/${familyId}`;
    const created = await call('POST', `${base}/expenses`, {
      token: a.token,
      body: expense(a, [a, b]),
    });
    const id = created.body.expense.id;

    const first = await pull(familyId, b);
    expect(ids(first.changes.expense)).toEqual([id]);
    expect(first.changes.expense[0].shares).toHaveLength(2);
    // The default categories are made on the first look and come along.
    expect(first.changes.category.length).toBeGreaterThan(0);

    const again = await pull(familyId, b, first.cursor, first.scope);
    expect(again.changes.expense).toEqual([]);
    expect(again.changes.category).toEqual([]);

    await call('PUT', `${base}/expenses/${id}`, {
      token: a.token,
      body: expense(a, [a, b], { amountCents: 2500 }),
    });
    const edited = await pull(familyId, b, first.cursor, first.scope);
    expect(edited.changes.expense.map((e: { amountCents: number }) => e.amountCents)).toEqual([
      2500,
    ]);

    await call('DELETE', `${base}/expenses/${id}`, { token: a.token });
    const deleted = await pull(familyId, b, edited.cursor, edited.scope);
    expect(deleted.gone).toEqual([{ entity: 'expense', id }]);
  });

  it('sends a changed expense the viewer can no longer see as gone', async () => {
    const { familyId, a, d } = await sharingFamily();
    const base = `/families/${familyId}/expenses`;
    const created = await call('POST', base, { token: a.token, body: expense(a, [a, d]) });
    const id = created.body.expense.id;

    const before = await pull(familyId, d);
    expect(ids(before.changes.expense)).toEqual([id]);

    await call('PUT', `${base}/${id}`, { token: a.token, body: expense(a, [a]) });
    const after = await pull(familyId, d, before.cursor, before.scope);
    expect(after.changes.expense).toEqual([]);
    expect(after.gone).toEqual([{ entity: 'expense', id }]);
  });

  it('starts over when what the viewer may see changes with no row changing', async () => {
    const { familyId, a, b } = await sharingFamily();
    const base = `/families/${familyId}/expenses`;
    const created = await call('POST', base, { token: a.token, body: expense(a, [a]) });

    // b is a's spouse, who sees a's own expenses by default.
    const before = await pull(familyId, b);
    expect(ids(before.changes.expense)).toEqual([created.body.expense.id]);

    await policy(a.token, { viewerId: b.user.id, category: 'expenses', access: 'off' });
    const after = await pull(familyId, b, before.cursor, before.scope);
    expect(after.reset).toBe(true);
    expect(after.scope).not.toBe(before.scope);
    expect(after.changes.expense).toEqual([]);
  });

  it('keeps budgets from a child and personal lists from everyone but their owner', async () => {
    const { familyId, members } = await makeFamily(3);
    const [a, b, child] = members as [Member, Member, Member];
    await db
      .update(familyMembers)
      .set({ role: 'child' })
      .where(eq(familyMembers.userId, child.user.id));
    const base = `/families/${familyId}`;
    await call('PUT', `${base}/expenses/budgets`, {
      token: a.token,
      body: { userId: b.user.id, limitCents: 5000 },
    });
    const mine = await call('POST', `${base}/todos/lists`, {
      token: a.token,
      body: { name: 'Mine', personal: true },
    });
    await call('POST', `${base}/todos`, {
      token: a.token,
      body: { listId: mine.body.list.id, title: 'Secret' },
    });

    expect((await pull(familyId, a)).changes.budget).toHaveLength(1);
    expect((await pull(familyId, a)).changes.todo).toHaveLength(1);
    const forChild = await pull(familyId, child);
    expect(forChild.changes.budget).toEqual([]);
    const forB = await pull(familyId, b);
    expect(forB.changes.todoList).toEqual([]);
    expect(forB.changes.todo).toEqual([]);

    // A money request in the same personal list reaches the one asked, alone.
    await call('POST', `${base}/todos`, {
      token: a.token,
      body: { listId: mine.body.list.id, title: 'Rent', assigneeId: b.user.id, kind: 'money' },
    });
    expect((await pull(familyId, b)).changes.todo.map((t: any) => t.title)).toEqual(['Rent']);
  });

  it('brings a recurring expense that came due', async () => {
    const { familyId, members } = await makeFamily(1);
    const [a] = members as [Member];
    const first = await pull(familyId, a);
    const day = 24 * 3600 * 1000;
    await call('POST', `/families/${familyId}/expenses/recurrences`, {
      token: a.token,
      body: {
        ...expense(a, [a], { spentAt: new Date(Date.now() - day).toISOString() }),
        interval: 'monthly',
      },
    });
    const next = await pull(familyId, a, first.cursor, first.scope);
    expect(next.changes.recurrence).toHaveLength(1);
    expect(next.changes.expense).toHaveLength(1);
  });

  it('answers 404 to someone outside the family', async () => {
    const { familyId } = await makeFamily(1);
    const { members } = await makeFamily(1);
    const res = await call('GET', `/families/${familyId}/sync`, { token: members[0]!.token });
    expect(res.status).toBe(404);
  });
});

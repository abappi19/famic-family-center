import { describe, expect, it } from 'vitest';

import { and, eq } from 'drizzle-orm';

import { db } from '../db/client';
import { familyMembers } from '../db/schema';
import { call, signUp } from './api.fixture';
import { makeFamily } from './family.fixture';

async function setup() {
  const { familyId, members } = await makeFamily(2);
  const [a, b] = members as [(typeof members)[0], (typeof members)[0]];
  return { familyId, a, b, base: `/families/${familyId}/todos` };
}

describe('todos', () => {
  it('answers 401 without a token and 404 to a non-member', async () => {
    const { base } = await setup();
    expect((await call('GET', base)).status).toBe(401);
    const stranger = await signUp('stranger');
    expect((await call('GET', base, { token: stranger.token })).status).toBe(404);
    expect((await call('GET', `${base}/lists`, { token: stranger.token })).status).toBe(404);
  });

  it('keeps a personal list, and its todos, to its owner', async () => {
    const { a, b, base } = await setup();
    const { body: mine } = await call('POST', `${base}/lists`, {
      token: a.token,
      body: { name: 'Mine', personal: true },
    });
    const { body: shared } = await call('POST', `${base}/lists`, {
      token: a.token,
      body: { name: 'Home', personal: false },
    });
    const { body: todo } = await call('POST', base, {
      token: a.token,
      body: { listId: mine.list.id, title: 'Secret' },
    });

    expect(
      (await call('GET', `${base}/lists`, { token: b.token })).body.lists.map((l: any) => l.id),
    ).toEqual([shared.list.id]);
    expect(
      (await call('POST', base, { token: b.token, body: { listId: mine.list.id, title: 'x' } }))
        .status,
    ).toBe(404);
    expect(
      (await call('PATCH', `${base}/${todo.todo.id}`, { token: b.token, body: { done: true } }))
        .status,
    ).toBe(404);
    expect((await call('DELETE', `${base}/${todo.todo.id}`, { token: b.token })).status).toBe(404);
    expect((await call('GET', base, { token: b.token })).body.todos).toHaveLength(0);
    expect((await call('GET', base, { token: a.token })).body.todos).toHaveLength(1);
  });

  it('assigns only to members and stamps the assignment once', async () => {
    const { a, b, base } = await setup();
    const { body: list } = await call('POST', `${base}/lists`, {
      token: a.token,
      body: { name: 'Home', personal: false },
    });
    const outsider = await signUp('outsider');
    const bad = await call('POST', base, {
      token: a.token,
      body: { listId: list.list.id, title: 'x', assigneeId: outsider.user.id },
    });
    expect(bad.status).toBe(400);

    const { body: made } = await call('POST', base, {
      token: a.token,
      body: { listId: list.list.id, title: 'Bins', assigneeId: b.user.id },
    });
    const stamped = made.todo.assignedAt;
    expect(stamped).toBeTruthy();
    const { body: edited } = await call('PATCH', `${base}/${made.todo.id}`, {
      token: a.token,
      body: { title: 'Bins out', assigneeId: b.user.id },
    });
    expect(edited.todo.assignedAt).toBe(stamped);
  });

  it('refuses to assign a task in a personal list to someone else', async () => {
    const { a, b, base } = await setup();
    const { body } = await call('POST', `${base}/lists`, {
      token: a.token,
      body: { name: 'Mine', personal: true },
    });
    const todo = (assignee: string) =>
      call('POST', base, {
        token: a.token,
        body: { listId: body.list.id, title: 'x', assigneeId: assignee },
      });
    expect((await todo(b.user.id)).status).toBe(400);
    expect((await todo(a.user.id)).status).toBe(200);
  });

  it('keeps a favour between the two people and stores an order list with item prices', async () => {
    const { a, b, base } = await setup();
    const { body: list } = await call('POST', `${base}/lists`, {
      token: a.token,
      body: { name: 'Mine', personal: true },
    });
    const favour = await call('POST', base, {
      token: a.token,
      body: { listId: list.list.id, title: 'Pick up Tuhin', assigneeId: b.user.id, kind: 'task' },
    });
    expect(favour.status).toBe(200);
    const seen = (await call('GET', base, { token: b.token })).body.todos;
    expect(seen.map((t: any) => t.title)).toEqual(['Pick up Tuhin']);

    const steps = [
      { id: 's1', title: 'Rice', done: false, priceCents: 65000 },
      { id: 's2', title: 'Eggs', done: true },
    ];
    const order = await call('POST', base, {
      token: a.token,
      body: {
        listId: list.list.id,
        title: 'Groceries',
        assigneeId: b.user.id,
        kind: 'order',
        steps,
      },
    });
    expect(order.body.todo).toMatchObject({ kind: 'order', steps });
  });

  it('keeps a money request between the two people and lets the one asked answer it', async () => {
    const { familyId, a, b, base } = await setup();
    const { body: list } = await call('POST', `${base}/lists`, {
      token: a.token,
      body: { name: 'Mine', personal: true },
    });
    const { body: created } = await call('POST', base, {
      token: a.token,
      body: {
        listId: list.list.id,
        title: 'School fees',
        assigneeId: b.user.id,
        kind: 'money',
        amountCents: 200000,
      },
    });
    const id = created.todo.id;
    expect(created.todo).toMatchObject({ kind: 'money', amountCents: 200000 });

    // b sees only that todo, not the rest of a's list, and can decline then pay it.
    await call('POST', base, { token: a.token, body: { listId: list.list.id, title: 'Private' } });
    const seen = (await call('GET', base, { token: b.token })).body.todos;
    expect(seen.map((t: any) => t.title)).toEqual(['School fees']);
    const declined = await call('PATCH', `${base}/${id}`, {
      token: b.token,
      body: { declined: true },
    });
    expect(declined.body.todo.declinedAt).not.toBeNull();

    const { body: paid } = await call('POST', `/families/${familyId}/expenses`, {
      token: b.token,
      body: {
        description: 'School fees',
        amountCents: 200000,
        currency: 'USD',
        paidBy: b.user.id,
        spentAt: new Date().toISOString(),
        split: [{ userId: a.user.id }],
        direction: 'transfer',
      },
    });
    const done = await call('PATCH', `${base}/${id}`, {
      token: b.token,
      body: { done: true, expenseId: paid.expense.id },
    });
    expect(done.body.todo).toMatchObject({
      declinedAt: null,
      expenseId: paid.expense.id,
      doneBy: b.user.id,
    });

    // Only a's own list may hold it; b cannot delete it, and an expense from elsewhere is refused.
    expect((await call('DELETE', `${base}/${id}`, { token: b.token })).status).toBe(404);
    const other = await setup();
    const { body: foreign } = await call('POST', `/families/${other.familyId}/expenses`, {
      token: other.a.token,
      body: {
        description: 'x',
        amountCents: 100,
        currency: 'USD',
        paidBy: other.a.user.id,
        spentAt: new Date().toISOString(),
        split: [{ userId: other.a.user.id }],
      },
    });
    expect(
      (
        await call('PATCH', `${base}/${id}`, {
          token: a.token,
          body: { expenseId: foreign.expense.id },
        })
      ).status,
    ).toBe(400);
  });

  it('repeats a todo when ticked, records who did it, and clears completed ones', async () => {
    const { a, b, base } = await setup();
    const { body: list } = await call('POST', `${base}/lists`, {
      token: a.token,
      body: { name: 'Chores', personal: false },
    });
    const dueAt = '2026-12-01T08:00:00.000Z';
    const { body: made } = await call('POST', base, {
      token: a.token,
      body: { listId: list.list.id, title: 'Bins', dueAt, repeat: 'weekly' },
    });
    const done = await call('PATCH', `${base}/${made.todo.id}`, {
      token: b.token,
      body: { done: true },
    });
    expect(done.body.todo).toMatchObject({ doneBy: b.user.id, repeat: null });
    const workdays = await call('POST', base, {
      token: a.token,
      body: { listId: list.list.id, title: 'Lunch box', dueAt, repeat: 'weekdays' },
    });
    expect(workdays.body.todo.repeat).toBe('weekdays');
    await call('DELETE', `${base}/${workdays.body.todo.id}`, { token: a.token });

    const all = (await call('GET', `${base}?listId=${list.list.id}`, { token: a.token })).body
      .todos;
    expect(all).toHaveLength(2);
    expect(all.find((t: any) => !t.doneAt)).toMatchObject({
      title: 'Bins',
      repeat: 'weekly',
      dueAt: '2026-12-08T08:00:00.000Z',
    });

    await call('DELETE', `${base}/lists/${list.list.id}/completed`, { token: a.token });
    const left = (await call('GET', `${base}?listId=${list.list.id}`, { token: a.token })).body
      .todos;
    expect(left).toHaveLength(1);

    const renamed = await call('PATCH', `${base}/lists/${list.list.id}`, {
      token: a.token,
      body: { name: 'House' },
    });
    expect(renamed.body.list.name).toBe('House');
  });

  it('stars a todo, puts it in the My Day of whoever adds it, and keeps its steps on the next copy', async () => {
    const { a, b, base } = await setup();
    const { body: list } = await call('POST', `${base}/lists`, {
      token: a.token,
      body: { name: 'Home', personal: false },
    });
    const steps = [
      { id: 's1', title: 'Rinse', done: true },
      { id: 's2', title: 'Dry', done: false },
    ];
    const { body: made } = await call('POST', base, {
      token: a.token,
      body: { listId: list.list.id, title: 'Dishes', important: true, steps, repeat: 'daily' },
    });
    expect(made.todo).toMatchObject({ important: true, steps, myDayOn: null });

    const planned = await call('PATCH', `${base}/${made.todo.id}`, {
      token: b.token,
      body: { myDay: '2026-12-29' },
    });
    expect(planned.body.todo).toMatchObject({ myDayOn: '2026-12-29', myDayBy: b.user.id });
    expect(
      (await call('PATCH', `${base}/${made.todo.id}`, { token: b.token, body: { myDay: 'today' } }))
        .status,
    ).toBe(400);

    await call('PATCH', `${base}/${made.todo.id}`, { token: a.token, body: { done: true } });
    const next = (await call('GET', `${base}?done=false`, { token: a.token })).body.todos[0];
    expect(next).toMatchObject({
      important: true,
      myDayOn: null,
      steps: [
        { id: 's1', title: 'Rinse', done: false },
        { id: 's2', title: 'Dry', done: false },
      ],
    });
  });

  it('toggles done, filters, and sorts open items first by due date', async () => {
    const { a, base } = await setup();
    const { body: list } = await call('POST', `${base}/lists`, {
      token: a.token,
      body: { name: 'Shop', personal: false, kind: 'shopping' },
    });
    expect(list.list.kind).toBe('shopping');
    const add = (title: string, dueAt?: string) =>
      call('POST', base, { token: a.token, body: { listId: list.list.id, title, dueAt } });
    const { body: late } = await add('Late', '2026-12-30T00:00:00.000Z');
    await add('Soon', '2026-12-28T00:00:00.000Z');
    await call('PATCH', `${base}/${late.todo.id}`, { token: a.token, body: { done: true } });

    const all = (await call('GET', base, { token: a.token })).body.todos;
    expect(all.map((t: any) => t.title)).toEqual(['Soon', 'Late']);
    expect((await call('GET', `${base}?done=true`, { token: a.token })).body.todos).toHaveLength(1);
    expect((await call('GET', `${base}?done=false`, { token: a.token })).body.todos[0].title).toBe(
      'Soon',
    );
  });

  it('files a list in a folder with a colour, orders, starts and moves its todos', async () => {
    const { a, b, base } = await setup();
    const { body: home } = await call('POST', `${base}/lists`, {
      token: a.token,
      body: { name: 'Home', personal: false, groupName: 'House', color: 'teal' },
    });
    expect(home.list).toMatchObject({ groupName: 'House', color: 'teal' });
    const edited = await call('PATCH', `${base}/lists/${home.list.id}`, {
      token: a.token,
      body: { groupName: null, color: 'rose' },
    });
    expect(edited.body.list).toMatchObject({ name: 'Home', groupName: null, color: 'rose' });

    const { body: mine } = await call('POST', `${base}/lists`, {
      token: a.token,
      body: { name: 'Mine', personal: true },
    });
    const { body: todo } = await call('POST', base, {
      token: a.token,
      body: { listId: home.list.id, title: 'Fix tap', position: 2.5, assigneeId: b.user.id },
    });
    expect(todo.todo.position).toBe(2.5);
    const started = await call('PATCH', `${base}/${todo.todo.id}`, {
      token: b.token,
      body: { started: true },
    });
    expect(started.body.todo.startedAt).not.toBeNull();

    // A personal list takes only its owner as assignee, so moving the task there needs a hand-back.
    expect(
      (
        await call('PATCH', `${base}/${todo.todo.id}`, {
          token: a.token,
          body: { listId: mine.list.id },
        })
      ).status,
    ).toBe(400);
    const moved = await call('PATCH', `${base}/${todo.todo.id}`, {
      token: a.token,
      body: { listId: mine.list.id, assigneeId: null },
    });
    expect(moved.body.todo.listId).toBe(mine.list.id);
  });

  it('lets only an admin delete a family list', async () => {
    const { a, b, base } = await setup();
    const { body: list } = await call('POST', `${base}/lists`, {
      token: b.token,
      body: { name: 'Home', personal: false },
    });
    expect((await call('DELETE', `${base}/lists/${list.list.id}`, { token: b.token })).status).toBe(
      403,
    );
    expect((await call('DELETE', `${base}/lists/${list.list.id}`, { token: a.token })).status).toBe(
      200,
    );
  });
});

describe('a child account', () => {
  it('manages only its own todos and personal lists', async () => {
    const { familyId, a, b, base } = await setup();
    await db
      .update(familyMembers)
      .set({ role: 'child' })
      .where(and(eq(familyMembers.familyId, familyId), eq(familyMembers.userId, b.user.id)));
    const { body: list } = await call('POST', `${base}/lists`, {
      token: a.token,
      body: { name: 'Home', personal: false },
    });

    expect(
      (
        await call('POST', `${base}/lists`, {
          token: b.token,
          body: { name: 'Shared', personal: false },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await call('POST', `${base}/lists`, {
          token: b.token,
          body: { name: 'Mine', personal: true },
        })
      ).status,
    ).toBe(200);

    const { body: theirs } = await call('POST', base, {
      token: a.token,
      body: { listId: list.list.id, title: 'Adult task' },
    });
    const { body: given } = await call('POST', base, {
      token: a.token,
      body: { listId: list.list.id, title: 'For child', assigneeId: b.user.id },
    });
    expect((await call('GET', base, { token: b.token })).body.todos).toHaveLength(2);
    expect(
      (await call('PATCH', `${base}/${theirs.todo.id}`, { token: b.token, body: { done: true } }))
        .status,
    ).toBe(403);
    expect((await call('DELETE', `${base}/${theirs.todo.id}`, { token: b.token })).status).toBe(
      403,
    );
    expect(
      (await call('PATCH', `${base}/${given.todo.id}`, { token: b.token, body: { done: true } }))
        .status,
    ).toBe(200);
    const own = await call('POST', base, {
      token: b.token,
      body: { listId: list.list.id, title: 'Mine' },
    });
    expect((await call('DELETE', `${base}/${own.body.todo.id}`, { token: b.token })).status).toBe(
      200,
    );
  });
});

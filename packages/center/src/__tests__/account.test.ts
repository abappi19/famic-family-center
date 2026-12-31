import { describe, expect, it } from 'vitest';

import { db } from '../db/client';
import { eq } from 'drizzle-orm';

import { expenses, todoLists, todos } from '../db/schema';
import { call, joinFamily, registerDevice, signUp } from './api.fixture';
import { deleteMe, useFakeGoogle } from './google.fixture';

useFakeGoogle();

async function familyOfTwo() {
  const owner = await signUp('own');
  const member = await signUp('mem');
  const created = await call('POST', '/families', { token: owner.token, body: { name: 'F' } });
  const familyId = created.body.family.id as string;
  await joinFamily(owner.token, familyId, member);
  return { owner, member, familyId };
}

async function addExpenseAndTodo(familyId: string, userId: string) {
  await db.insert(expenses).values({
    familyId,
    description: 'Rice',
    amountCents: 1200,
    currency: 'USD',
    baseAmountCents: 1200,
    paidBy: userId,
    spentAt: new Date(),
    createdBy: userId,
  });
  const [list] = await db.insert(todoLists).values({ familyId, name: 'Home' }).returning();
  await db.insert(todoLists).values({ familyId, name: 'Mine', ownerId: userId });
  await db
    .insert(todos)
    .values({ listId: list!.id, title: 'Fix tap', createdBy: userId, assigneeId: userId });
}

describe('account export', () => {
  it('returns the profile, families, expenses and todos', async () => {
    const { member, familyId } = await familyOfTwo();
    await addExpenseAndTodo(familyId, member.user.id);
    // A session still linking can't export.
    expect((await call('GET', '/me/export', { token: member.token })).status).toBe(409);
    await registerDevice(member.token);

    const exported = await call('GET', '/me/export', { token: member.token });
    expect(exported.body.user).toMatchObject({ id: member.user.id, username: member.username });
    expect(exported.body.user.passwordHash).toBeUndefined();
    expect(exported.body.families).toHaveLength(1);
    expect(exported.body.expenses.map((e: any) => e.description)).toEqual(['Rice']);
    expect(exported.body.todos.map((t: any) => t.title)).toEqual(['Fix tap']);
    expect(exported.body.todoLists.map((l: any) => l.name)).toEqual(['Mine']);
    expect(exported.body.birthdate).toBeNull();
  });
});

describe('account deletion', () => {
  it('needs a Google token, then signs out and leaves a former member behind', async () => {
    const { owner, member, familyId } = await familyOfTwo();
    await registerDevice(member.token);
    await addExpenseAndTodo(familyId, member.user.id);

    expect((await call('DELETE', '/me', { token: member.token, body: {} })).status).toBe(400);
    // A refused delete must not end the session.
    expect((await call('GET', '/me', { token: member.token })).status).toBe(200);
    expect((await deleteMe(member)).status).toBe(200);

    expect((await call('GET', '/me', { token: member.token })).status).toBe(401);
    const detail = await call('GET', `/families/${familyId}`, { token: owner.token });
    expect(detail.body.members).toHaveLength(1);
    const devices = await call('GET', `/families/${familyId}/devices`, { token: owner.token });
    expect(devices.body.devices).toHaveLength(0);

    const rows = await db.select().from(expenses);
    expect(rows.some((row) => row.paidBy === member.user.id)).toBe(true);
    expect(await db.select().from(todoLists).where(eq(todoLists.ownerId, member.user.id))).toEqual(
      [],
    );
  });

  it('refuses while the user owns a family others are in, and deletes a family they are alone in', async () => {
    const { owner } = await familyOfTwo();
    expect((await deleteMe(owner)).status).toBe(409);

    const solo = await signUp('solo');
    const created = await call('POST', '/families', { token: solo.token, body: { name: 'Alone' } });
    expect((await deleteMe(solo)).status).toBe(200);
    const again = await signUp('peek');
    expect(
      (await call('GET', `/families/${created.body.family.id}`, { token: again.token })).status,
    ).toBe(404);
  });

  it('refuses a child under 13, who a parent removes instead', async () => {
    const { owner, member, familyId } = await familyOfTwo();
    await call('PATCH', `/families/${familyId}/members/${member.user.id}`, {
      token: owner.token,
      body: { role: 'child' },
    });
    expect((await deleteMe(member)).status).toBe(403);
  });
});

import { describe, expect, it } from 'vitest';

import { and, eq } from 'drizzle-orm';

import { db } from '../db/client';
import { familyMembers } from '../db/schema';
import { call, signUp } from './api.fixture';
import { makeFamily } from './family.fixture';

const spentAt = '2026-12-10T10:00:00.000Z';

async function setup() {
  const { familyId, members } = await makeFamily(3);
  const [a, b, c] = members as [(typeof members)[0], (typeof members)[0], (typeof members)[0]];
  const base = `/families/${familyId}/expenses`;
  const body = (over = {}) => ({
    description: 'Groceries',
    amountCents: 1000,
    currency: 'USD',
    paidBy: a.user.id,
    spentAt,
    split: [a, b, c].map((m) => ({ userId: m.user.id })),
    ...over,
  });
  return { familyId, a, b, c, base, body };
}

describe('expense authorization', () => {
  it('answers 401 without a token and 404 to a non-member', async () => {
    const { base, body } = await setup();
    expect((await call('GET', base)).status).toBe(401);
    const stranger = await signUp('stranger');
    for (const [method, path, options] of [
      ['GET', base, {}],
      ['POST', base, { body: body() }],
      ['GET', `${base}/summary`, {}],
      ['GET', `${base}/categories`, {}],
      ['GET', `${base}/budgets`, {}],
    ] as const) {
      expect((await call(method, path, { token: stranger.token, ...options })).status).toBe(404);
    }
  });

  it('lets only the creator or an admin change an expense', async () => {
    const { a, b, c, base, body } = await setup();
    const { body: created } = await call('POST', base, {
      token: b.token,
      body: body({ paidBy: b.user.id }),
    });
    const id = created.expense.id;

    expect((await call('PUT', `${base}/${id}`, { token: c.token, body: body() })).status).toBe(403);
    expect((await call('DELETE', `${base}/${id}`, { token: c.token })).status).toBe(403);
    expect(
      (await call('PUT', `${base}/${id}`, { token: b.token, body: body({ amountCents: 1200 }) }))
        .status,
    ).toBe(200);
    expect((await call('DELETE', `${base}/${id}`, { token: a.token })).status).toBe(200);
  });

  it('rejects negative and fractional shares', async () => {
    const { a, b, base, body } = await setup();
    for (const [x, y] of [
      [1500, -500],
      [500.5, 499.5],
    ]) {
      const split = [
        { userId: a.user.id, amountCents: x },
        { userId: b.user.id, amountCents: y },
      ];
      expect((await call('POST', base, { token: a.token, body: body({ split }) })).status).toBe(
        400,
      );
    }
  });

  it('rejects a category from another family', async () => {
    const { a, base, body } = await setup();
    const other = await setup();
    const { body: cats } = await call('GET', `${other.base}/categories`, { token: other.a.token });
    const res = await call('POST', base, {
      token: a.token,
      body: body({ categoryId: cats.categories[0].id }),
    });
    expect(res.status).toBe(400);
  });

  it('rejects a payer who is not in the family', async () => {
    const { a, base, body } = await setup();
    const outsider = await signUp('outsider');
    expect(
      (await call('POST', base, { token: a.token, body: body({ paidBy: outsider.user.id }) }))
        .status,
    ).toBe(400);
  });

  it('rejects people who are not in the family', async () => {
    const { a, base, body } = await setup();
    const outsider = await signUp('outsider');
    const res = await call('POST', base, {
      token: a.token,
      body: body({ split: [{ userId: outsider.user.id }] }),
    });
    expect(res.status).toBe(400);
  });
});

describe('expenses', () => {
  it('splits equally to the cent and rejects shares that do not add up', async () => {
    const { a, base, body } = await setup();
    const { body: ok } = await call('POST', base, {
      token: a.token,
      body: body({ amountCents: 1000 }),
    });
    expect(ok.expense.shares.map((s: any) => s.amountCents).sort()).toEqual([333, 333, 334]);

    const bad = await call('POST', base, {
      token: a.token,
      body: body({
        split: [
          { userId: a.user.id, amountCents: 1 },
          { userId: a.user.id, amountCents: 2 },
        ],
      }),
    });
    expect(bad.status).toBe(400);
  });

  it('needs a rate for a foreign currency and locks it at entry', async () => {
    const { a, base, body } = await setup();
    expect(
      (await call('POST', base, { token: a.token, body: body({ currency: 'EUR' }) })).status,
    ).toBe(400);
    const { body: res } = await call('POST', base, {
      token: a.token,
      body: body({ currency: 'EUR', rate: 1.1 }),
    });
    expect(res.expense.baseAmountCents).toBe(1100);
    expect(res.expense.shares.reduce((t: number, s: any) => t + s.baseAmountCents, 0)).toBe(1100);
  });

  it('filters the list and sums the summary, who owes whom included', async () => {
    const { a, b, c, base, body } = await setup();
    await call('POST', base, { token: a.token, body: body({ amountCents: 3000 }) });
    await call('POST', base, {
      token: b.token,
      body: body({
        amountCents: 600,
        paidBy: b.user.id,
        spentAt: '2026-11-05T10:00:00.000Z',
        split: [{ userId: a.user.id }, { userId: b.user.id }],
      }),
    });

    expect(
      (await call('GET', `${base}?paidBy=${b.user.id}`, { token: a.token })).body.expenses,
    ).toHaveLength(1);
    expect(
      (await call('GET', `${base}?memberId=${c.user.id}`, { token: a.token })).body.expenses,
    ).toHaveLength(1);
    expect(
      (await call('GET', `${base}?from=2026-12-01T00:00:00Z`, { token: a.token })).body.expenses,
    ).toHaveLength(1);

    const { body: s } = await call('GET', `${base}/summary`, { token: a.token });
    expect(s.totalCents).toBe(3600);
    expect(s.byMonth.map((m: any) => m.month)).toEqual(['2026-11', '2026-12']);
    // a is owed 1700 (paid 3000, owes 1300), b owes 700, c owes 1000.
    expect(s.settlements.reduce((t: number, x: any) => t + x.amountCents, 0)).toBe(1700);

    const pay = await call('POST', `${base}/settlements`, {
      token: c.token,
      body: { fromUser: c.user.id, toUser: a.user.id, amountCents: 1000 },
    });
    expect(pay.status).toBe(200);
    const after = await call('GET', `${base}/summary`, { token: a.token });
    expect(after.body.balances.find((x: any) => x.userId === c.user.id).balance).toBe(0);
    expect(after.body.byMember.find((x: any) => x.userId === c.user.id).owed).toBe(1000);
  });

  it('keeps income and transfers out of spending and balances', async () => {
    const { a, b, base, body } = await setup();
    await call('POST', base, { token: a.token, body: body({ amountCents: 3000 }) });
    const income = await call('POST', base, {
      token: a.token,
      body: body({ amountCents: 50000, direction: 'in', split: [{ userId: a.user.id }] }),
    });
    expect(income.body.expense.direction).toBe('in');
    const transfer = body({
      amountCents: 2000,
      paidBy: b.user.id,
      direction: 'transfer',
      split: [{ userId: a.user.id }],
    });
    expect((await call('POST', base, { token: b.token, body: transfer })).status).toBe(200);
    // A transfer to yourself, or to several people, is refused.
    for (const split of [[{ userId: b.user.id }], [{ userId: a.user.id }, { userId: b.user.id }]])
      expect(
        (await call('POST', base, { token: b.token, body: { ...transfer, split } })).status,
      ).toBe(400);

    const { body: s } = await call('GET', `${base}/summary`, { token: a.token });
    expect(s.totalCents).toBe(3000);
    expect(s.incomeCents).toBe(50000);
    expect(s.balances.find((x: any) => x.userId === b.user.id).balance).toBe(-1000);

    // An older app's edit sends no direction; the income stays income.
    const old = body({ amountCents: 60000, split: [{ userId: a.user.id }] });
    const edited = await call('PUT', `${base}/${income.body.expense.id}`, {
      token: a.token,
      body: old,
    });
    expect(edited.body.expense.direction).toBe('in');
  });

  it('adds recurring expenses once each, however often it is read', async () => {
    const { a, base, body } = await setup();
    const start = new Date(Date.now() - 15 * 24 * 3600 * 1000).toISOString();
    await call('POST', `${base}/recurrences`, {
      token: a.token,
      body: { ...body({ spentAt: start }), interval: 'weekly' },
    });
    const first = (await call('GET', base, { token: a.token })).body.expenses.length;
    const second = (await call('GET', base, { token: a.token })).body.expenses.length;
    expect(first).toBe(3);
    expect(second).toBe(3);
  });

  it('reports budget use and warns from 80 percent', async () => {
    const { a, base, body } = await setup();
    await call('POST', base, {
      token: a.token,
      body: body({ amountCents: 1050, spentAt: new Date().toISOString() }),
    });
    await call('PUT', `${base}/budgets`, {
      token: a.token,
      body: { userId: a.user.id, limitCents: 300 },
    });
    await call('PUT', `${base}/budgets`, {
      token: a.token,
      body: { userId: a.user.id, limitCents: 400 },
    });
    const { body: res } = await call('GET', `${base}/budgets`, { token: a.token });
    expect(res.budgets).toHaveLength(1);
    expect(res.budgets[0]).toMatchObject({ limitCents: 400, spentCents: 350, state: 'warning' });
  });

  it('seeds the standard categories on first read', async () => {
    const { a, base } = await setup();
    const { body: res } = await call('GET', `${base}/categories`, { token: a.token });
    expect(res.categories.length).toBeGreaterThan(3);
    expect(
      (await call('GET', `${base}/categories`, { token: a.token })).body.categories,
    ).toHaveLength(res.categories.length);
  });

  it('renames a category, for adults of its own family only', async () => {
    const { a, base } = await setup();
    const id = (await call('GET', `${base}/categories`, { token: a.token })).body.categories[0].id;
    const renamed = await call('PATCH', `${base}/categories/${id}`, {
      token: a.token,
      body: { name: 'Food' },
    });
    expect(renamed.body.category.name).toBe('Food');
    const stranger = await signUp('stranger');
    expect(
      (
        await call('PATCH', `${base}/categories/${id}`, {
          token: stranger.token,
          body: { name: 'x' },
        })
      ).status,
    ).toBe(404);
  });
});

describe('recurring expenses', () => {
  it('edits a rule in place', async () => {
    const { a, base, body } = await setup();
    const start = new Date(Date.now() + 5 * 24 * 3600 * 1000).toISOString();
    const { body: made } = await call('POST', `${base}/recurrences`, {
      token: a.token,
      body: { ...body({ spentAt: start }), interval: 'monthly' },
    });
    const id = made.recurrence.id;
    const edited = await call('PUT', `${base}/recurrences/${id}`, {
      token: a.token,
      body: { ...body({ spentAt: start, amountCents: 2500 }), interval: 'weekly' },
    });
    expect(edited.body.recurrence).toMatchObject({ id, amountCents: 2500, interval: 'weekly' });
    const missing = await call('PUT', `${base}/recurrences/${crypto.randomUUID()}`, {
      token: a.token,
      body: { ...body({ spentAt: start }), interval: 'weekly' },
    });
    expect(missing.status).toBe(404);
  });

  it('still loads the list after a member in a rule has left', async () => {
    const { familyId, a, b, base, body } = await setup();
    const start = new Date(Date.now() - 20 * 24 * 3600 * 1000).toISOString();
    await call('POST', `${base}/recurrences`, {
      token: a.token,
      body: { ...body({ spentAt: start }), interval: 'monthly' },
    });
    await db
      .delete(familyMembers)
      .where(and(eq(familyMembers.familyId, familyId), eq(familyMembers.userId, b.user.id)));

    const first = await call('GET', base, { token: a.token });
    expect(first.status).toBe(200);
    expect(first.body.expenses).toHaveLength(0);
    expect((await call('GET', base, { token: a.token })).status).toBe(200);
  });

  it('adds a bounded number per read and refuses a start more than a year back', async () => {
    const { a, base, body } = await setup();
    const old = new Date(Date.now() - 300 * 24 * 3600 * 1000).toISOString();
    await call('POST', `${base}/recurrences`, {
      token: a.token,
      body: { ...body({ spentAt: old }), interval: 'weekly' },
    });
    expect((await call('GET', base, { token: a.token })).body.expenses).toHaveLength(24);
    expect((await call('GET', base, { token: a.token })).body.expenses.length).toBeGreaterThan(24);

    const tooOld = new Date(Date.now() - 400 * 24 * 3600 * 1000).toISOString();
    const res = await call('POST', `${base}/recurrences`, {
      token: a.token,
      body: { ...body({ spentAt: tooOld }), interval: 'weekly' },
    });
    expect(res.status).toBe(400);
  });
});

describe('a child account', () => {
  it('reads the family expenses but cannot change money or see budgets', async () => {
    const { familyId, a, b, base, body } = await setup();
    await db
      .update(familyMembers)
      .set({ role: 'child' })
      .where(and(eq(familyMembers.familyId, familyId), eq(familyMembers.userId, b.user.id)));
    const { body: made } = await call('POST', base, { token: a.token, body: body() });

    expect((await call('GET', base, { token: b.token })).status).toBe(200);
    expect((await call('GET', `${base}/summary`, { token: b.token })).status).toBe(200);
    expect((await call('GET', `${base}/budgets`, { token: b.token })).status).toBe(403);

    const writes = [
      ['POST', base, { body: body() }],
      ['PUT', `${base}/${made.expense.id}`, { body: body() }],
      ['DELETE', `${base}/${made.expense.id}`, {}],
      ['POST', `${base}/categories`, { body: { name: 'x' } }],
      ['POST', `${base}/recurrences`, { body: { ...body(), interval: 'monthly' } }],
      ['PUT', `${base}/budgets`, { body: { userId: b.user.id, limitCents: 100 } }],
      [
        'POST',
        `${base}/settlements`,
        { body: { fromUser: b.user.id, toUser: a.user.id, amountCents: 100 } },
      ],
    ] as const;
    for (const [method, path, options] of writes) {
      expect(
        (await call(method, path, { token: b.token, ...options })).status,
        `${method} ${path}`,
      ).toBe(403);
    }
  });
});

describe('amount limits', () => {
  it('refuses an absurd amount, rate or budget', async () => {
    const { a, base, body } = await setup();
    expect(
      (await call('POST', base, { token: a.token, body: body({ amountCents: 1e15 }) })).status,
    ).toBe(400);
    expect(
      (await call('POST', base, { token: a.token, body: body({ currency: 'EUR', rate: 1e9 }) }))
        .status,
    ).toBe(400);
    expect(
      (
        await call('PUT', `${base}/budgets`, {
          token: a.token,
          body: { userId: a.user.id, limitCents: 1e15 },
        })
      ).status,
    ).toBe(400);
  });
});

describe('expense visibility', () => {
  it('hides what somebody else paid and did not share, until they share it or include you', async () => {
    const { a, b, c, base, body } = await setup();
    const solo = (m: typeof b) =>
      body({ paidBy: m.user.id, amountCents: 700, split: [{ userId: m.user.id }] });

    await call('POST', base, { token: b.token, body: solo(b) });
    await call('POST', base, {
      token: b.token,
      body: body({
        paidBy: b.user.id,
        amountCents: 900,
        split: [{ userId: b.user.id }, { userId: a.user.id }],
      }),
    });

    const seenBy = async (m: typeof a) =>
      (await call('GET', base, { token: m.token })).body.expenses
        .map((e: any) => e.amountCents)
        .toSorted();
    expect(await seenBy(b)).toEqual([700, 900]);
    expect(await seenBy(a)).toEqual([900]);
    expect(await seenBy(c)).toEqual([]);

    const summary = (await call('GET', `${base}/summary`, { token: a.token })).body;
    expect(summary.totalCents).toBe(900);
    expect(
      await call('PUT', '/sharing/policies', {
        token: b.token,
        body: { viewerId: a.user.id, category: 'expenses', access: 'auto' },
      }).then((r) => r.status),
    ).toBe(200);
    expect(await seenBy(a)).toEqual([700, 900]);
    expect(await seenBy(c)).toEqual([]);
    expect((await call('GET', `${base}/summary`, { token: a.token })).body.totalCents).toBe(1600);
  });
});

describe('settlements and recurrences follow the same privacy', () => {
  it('hides a private recurrence and an unrelated payment from others', async () => {
    const { a, b, c, base, body } = await setup();
    await call('POST', `${base}/recurrences`, {
      token: b.token,
      body: {
        ...body({ paidBy: b.user.id, split: [{ userId: b.user.id }] }),
        interval: 'monthly',
      },
    });
    await call('POST', `${base}/settlements`, {
      token: b.token,
      body: { fromUser: b.user.id, toUser: c.user.id, amountCents: 300 },
    });
    const seen = async (m: typeof a) => ({
      r: (await call('GET', `${base}/recurrences`, { token: m.token })).body.recurrences.length,
      s: (await call('GET', `${base}/settlements`, { token: m.token })).body.settlements.length,
    });
    expect(await seen(b)).toEqual({ r: 1, s: 1 });
    expect(await seen(c)).toEqual({ r: 0, s: 1 });
    expect(await seen(a)).toEqual({ r: 0, s: 0 });
  });

  it('lets only the payer, the payee or an admin record a payment', async () => {
    const { a, b, c, base } = await setup();
    const pay = (m: typeof a, from: typeof a, to: typeof a) =>
      call('POST', `${base}/settlements`, {
        token: m.token,
        body: { fromUser: from.user.id, toUser: to.user.id, amountCents: 100 },
      }).then((r) => r.status);
    expect(await pay(c, a, b)).toBe(403);
    expect(await pay(b, a, b)).toBe(200);
    expect(await pay(a, b, c)).toBe(200);
  });
});

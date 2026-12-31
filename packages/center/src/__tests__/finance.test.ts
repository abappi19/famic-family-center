import { randomUUID } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { call, type signUp } from './api.fixture';
import { makeFamily } from './family.fixture';

type Member = Awaited<ReturnType<typeof signUp>>;
type Row = { id: string; name: string; kind: string } & Record<string, unknown>;

let opCount = 0;
const op = (entity: string, rowId: string, fields?: object, action = 'upsert') => ({
  id: `finance-op-${++opCount}`,
  entity,
  action,
  rowId,
  fields,
});

async function push(familyId: string, who: Member, ...ops: ReturnType<typeof op>[]) {
  const res = await call('POST', `/families/${familyId}/sync`, { token: who.token, body: { ops } });
  expect(res.status).toBe(200);
  return res.body.results.map((r: { status: string }) => r.status) as string[];
}

const pull = async (familyId: string, who: Member) =>
  (await call('GET', `/families/${familyId}/sync?wallets=1`, { token: who.token })).body;

const entry = (paidBy: Member, over = {}) => ({
  description: 'Market',
  amountCents: 3000,
  currency: 'USD',
  paidBy: paidBy.user.id,
  spentAt: new Date().toISOString(),
  split: [{ userId: paidBy.user.id }],
  ...over,
});

async function setup() {
  const { familyId, members } = await makeFamily(1);
  const a = members[0] as Member;
  const categories: Row[] = (await pull(familyId, a)).changes.category;
  const out = categories.filter((c) => c.kind === 'out');
  return { familyId, a, food: out[0]!.id, home: out[1]!.id };
}

describe('finance', () => {
  it('splits an entry across categories, filed under the biggest part, with clean labels', async () => {
    const { familyId, a, food, home } = await setup();
    const id = randomUUID();
    const parts = [
      { categoryId: food, amountCents: 1000 },
      { categoryId: home, amountCents: 2000 },
    ];
    expect(
      await push(
        familyId,
        a,
        op('expense', id, entry(a, { parts, labels: [' Trip ', 'trip', 'Eid'] })),
        // Parts that don't add up, or one category twice, are refused.
        op(
          'expense',
          randomUUID(),
          entry(a, { parts: [parts[0], { ...parts[1], amountCents: 5 }] }),
        ),
        op(
          'expense',
          randomUUID(),
          entry(a, { parts: [parts[0], { ...parts[0], amountCents: 2000 }] }),
        ),
      ),
    ).toEqual(['applied', 'rejected', 'rejected']);
    const row = (await pull(familyId, a)).changes.expense.find((e: Row) => e.id === id);
    expect(row).toMatchObject({ categoryId: home, labels: ['trip', 'eid'], parts });

    // An edit without labels or parts (an older app) keeps them; null puts it back in one category.
    expect(await push(familyId, a, op('expense', id, { note: 'weekly' }))).toEqual(['applied']);
    expect(await push(familyId, a, op('expense', id, { parts: null, categoryId: food }))).toEqual([
      'applied',
    ]);
    const after = (await pull(familyId, a)).changes.expense.find((e: Row) => e.id === id);
    expect(after).toMatchObject({ categoryId: food, labels: ['trip', 'eid'], parts: null });
  });

  it('groups categories one level deep and frees the children when a group goes', async () => {
    const { familyId, a, food, home } = await setup();
    const rice = randomUUID();
    expect(
      await push(
        familyId,
        a,
        op('category', rice, { name: 'Rice', parentId: food, sortOrder: 3 }),
        op('category', randomUUID(), { name: 'Grain', parentId: rice }),
        // A group can't go inside another.
        op('category', food, { parentId: home }),
      ),
    ).toEqual(['applied', 'rejected', 'rejected']);
    await push(familyId, a, op('category', food, undefined, 'delete'));
    const row = (await pull(familyId, a)).changes.category.find((c: Row) => c.id === rice);
    expect(row).toMatchObject({ parentId: null, sortOrder: 3 });
  });

  it('keeps wallet kinds and a card limit', async () => {
    const { familyId, a } = await setup();
    const card = randomUUID();
    await push(
      familyId,
      a,
      op('wallet', card, { name: 'Visa', kind: 'card', creditLimitCents: 50_000 }),
    );
    const row = (await pull(familyId, a)).changes.wallet.find((w: Row) => w.id === card);
    expect(row).toMatchObject({ kind: 'card', creditLimitCents: 50_000 });
  });

  it('allows an overall budget with rollover', async () => {
    const { familyId, a } = await setup();
    const id = randomUUID();
    expect(
      await push(familyId, a, op('budget', id, { limitCents: 100_000, rollover: true })),
    ).toEqual(['applied']);
    const row = (await pull(familyId, a)).changes.budget.find((b: Row) => b.id === id);
    expect(row).toMatchObject({ categoryId: null, userId: null, rollover: true });
  });

  it('leaves a bill to confirm for the app, and repeats every other interval', async () => {
    const { familyId, a } = await setup();
    const day = 86_400_000;
    const bill = randomUUID();
    const rule = randomUUID();
    const start = new Date(Date.now() - 3 * day).toISOString();
    await push(
      familyId,
      a,
      op(
        'recurrence',
        bill,
        entry(a, { description: 'Rent', interval: 'monthly', confirm: true, spentAt: start }),
      ),
      op(
        'recurrence',
        rule,
        entry(a, { description: 'Milk', interval: 'daily', every: 2, spentAt: start }),
      ),
    );
    const rows = (await pull(familyId, a)).changes.expense as Row[];
    expect(rows.filter((e) => e.description === 'Rent')).toHaveLength(0);
    // Three days back, every other day: day -3 and day -1.
    expect(rows.filter((e) => e.description === 'Milk')).toHaveLength(2);
  });
});

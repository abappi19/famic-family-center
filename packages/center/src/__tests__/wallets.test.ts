import { randomUUID } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { call, type signUp } from './api.fixture';
import { makeFamily } from './family.fixture';

type Member = Awaited<ReturnType<typeof signUp>>;
type Row = { id: string; name: string; kind?: string; archivedAt?: string | null };

let opCount = 0;
const op = (entity: string, rowId: string, fields?: object, action = 'upsert') => ({
  id: `wallet-op-${++opCount}`,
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

const pull = async (familyId: string, who: Member, query = 'wallets=1') =>
  (await call('GET', `/families/${familyId}/sync?${query}`, { token: who.token })).body;

const entry = (paidBy: Member, over = {}) => ({
  description: 'Rice',
  amountCents: 1000,
  currency: 'USD',
  paidBy: paidBy.user.id,
  spentAt: new Date().toISOString(),
  split: [{ userId: paidBy.user.id }],
  ...over,
});

async function family() {
  const { familyId, members } = await makeFamily(2);
  return { familyId, members: members as [Member, Member] };
}

describe('wallets', () => {
  it('reach only apps that ask, with a Cash wallet made on the first look', async () => {
    const { familyId, members } = await family();
    const old = await pull(familyId, members[0], 'cursor=0');
    expect(old.changes.wallet).toBeUndefined();

    const now = await pull(
      familyId,
      members[0],
      `cursor=${old.cursor}&scope=${old.scope}&wallets=1`,
    );
    // Asking for wallets changes the scope, so the pull starts over.
    expect(now.reset).toBe(true);
    expect(now.changes.wallet.map((w: Row) => w.name)).toEqual(['Cash']);
  });

  it('holds entries, moves money between wallets, and is archived rather than deleted', async () => {
    const { familyId, members } = await family();
    const [a] = members;
    const bank = randomUUID();
    const cash = (await pull(familyId, a)).changes.wallet[0].id;
    expect(
      await push(familyId, a, op('wallet', bank, { name: 'Bank', openingCents: 5000 })),
    ).toEqual(['applied']);

    const spent = randomUUID();
    const moved = randomUUID();
    expect(
      await push(
        familyId,
        a,
        op('expense', spent, entry(a, { walletId: bank })),
        op('expense', moved, entry(a, { direction: 'transfer', walletId: bank, toWalletId: cash })),
        // A move needs a different wallet to go to.
        op('expense', randomUUID(), entry(a, { direction: 'transfer', walletId: bank })),
        op('expense', randomUUID(), entry(a, { walletId: randomUUID() })),
      ),
    ).toEqual(['applied', 'applied', 'rejected', 'rejected']);

    // Switching an entry to income keeps its wallet.
    expect(await push(familyId, a, op('expense', spent, { direction: 'in' }))).toEqual(['applied']);
    const rows = (await pull(familyId, a)).changes.expense;
    expect(rows.find((e: Row) => e.id === spent)).toMatchObject({
      direction: 'in',
      walletId: bank,
    });
    expect(rows.find((e: Row) => e.id === moved)).toMatchObject({ toWalletId: cash });

    expect(await push(familyId, a, op('wallet', bank, undefined, 'delete'))).toEqual(['rejected']);
    expect(await push(familyId, a, op('wallet', bank, { archived: true }))).toEqual(['applied']);
    const bankRow = (await pull(familyId, a)).changes.wallet.find((w: Row) => w.id === bank);
    expect(bankRow.archivedAt).toBeTruthy();
  });

  it('keeps a personal wallet to its owner', async () => {
    const { familyId, members } = await family();
    const [a, b] = members;
    const mine = randomUUID();
    await push(familyId, a, op('wallet', mine, { name: 'Pocket', personal: true }));
    expect((await pull(familyId, a)).changes.wallet.map((w: Row) => w.id)).toContain(mine);
    expect((await pull(familyId, b)).changes.wallet.map((w: Row) => w.id)).not.toContain(mine);
    expect(await push(familyId, b, op('wallet', mine, { name: 'Mine now' }))).toEqual(['rejected']);
  });
});

describe('categories', () => {
  it('come in an expense and an income set, and can be archived and coloured', async () => {
    const { familyId, members } = await family();
    const [a] = members;
    const categories: Row[] = (await pull(familyId, a)).changes.category;
    expect(categories.filter((c) => c.kind === 'in').map((c) => c.name)).toContain('Salary');
    expect(categories.filter((c) => c.kind === 'out').length).toBeGreaterThan(0);

    const salary = categories.find((c) => c.name === 'Salary')!;
    expect(
      await push(familyId, a, op('category', salary.id, { archived: true, color: '#3366cc' })),
    ).toEqual(['applied']);
    const after = (await pull(familyId, a)).changes.category.find((c: Row) => c.id === salary.id);
    expect(after).toMatchObject({ color: '#3366cc', kind: 'in' });
    expect(after.archivedAt).toBeTruthy();
  });
});

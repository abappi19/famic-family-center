import { describe, expect, it } from 'vitest';

import { call } from './api.fixture';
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

describe('child role', () => {
  it('lets a child view expenses and the summary but not change anything or see budgets', async () => {
    const { familyId, a, b, base, body } = await setup();
    await call('PATCH', `/families/${familyId}/members/${b.user.id}`, {
      token: a.token,
      body: { role: 'child' },
    });
    const { body: created } = await call('POST', base, { token: a.token, body: body() });
    const id = created.expense.id;

    expect((await call('GET', base, { token: b.token })).status).toBe(200);
    expect((await call('GET', `${base}/summary`, { token: b.token })).status).toBe(200);
    expect((await call('GET', `${base}/budgets`, { token: b.token })).status).toBe(403);
    expect((await call('POST', base, { token: b.token, body: body() })).status).toBe(403);
    expect((await call('PUT', `${base}/${id}`, { token: b.token, body: body() })).status).toBe(403);
    expect((await call('DELETE', `${base}/${id}`, { token: b.token })).status).toBe(403);
    const budget = await call('PUT', `${base}/budgets`, {
      token: b.token,
      body: { userId: b.user.id, limitCents: 1000 },
    });
    expect(budget.status).toBe(403);
  });

  it('can’t create a family', async () => {
    const { familyId, a, b } = await setup();
    await call('PATCH', `/families/${familyId}/members/${b.user.id}`, {
      token: a.token,
      body: { role: 'child' },
    });
    const created = await call('POST', '/families', { token: b.token, body: { name: 'Mine' } });
    expect(created.status).toBe(403);
  });
});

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

describe('expense regressions', () => {
  it('still lists after a recurrence member leaves the family', async () => {
    const { familyId, a, c, base, body } = await setup();
    const start = new Date(Date.now() - 15 * 24 * 3600 * 1000).toISOString();
    await call('POST', `${base}/recurrences`, {
      token: a.token,
      body: { ...body({ spentAt: start }), interval: 'weekly' },
    });
    await call('DELETE', `/families/${familyId}/members/${c.user.id}`, { token: a.token });
    expect((await call('GET', base, { token: a.token })).status).toBe(200);
  });

  it('caps catch-up of an old recurrence', async () => {
    const { a, base, body } = await setup();
    await call('POST', `${base}/recurrences`, {
      token: a.token,
      body: { ...body({ spentAt: '2000-01-01T00:00:00.000Z' }), interval: 'daily' },
    });
    const { body: list } = await call('GET', base, { token: a.token });
    expect(list.expenses.length).toBeLessThanOrEqual(100);
  });

  it('rejects a categoryId from outside the family', async () => {
    const { a, base, body } = await setup();
    const other = await setup();
    const { body: cats } = await call('GET', `${other.base}/categories`, { token: other.a.token });
    const foreign = cats.categories[0].id;
    const res = await call('POST', base, { token: a.token, body: body({ categoryId: foreign }) });
    expect([400, 404]).toContain(res.status);
  });
});

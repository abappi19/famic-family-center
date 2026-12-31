import { describe, expect, it } from 'vitest';

import { call, signUp } from './api.fixture';
import { makeFamily } from './family.fixture';

async function withPending() {
  const { familyId, members } = await makeFamily(1);
  const [admin] = members as [(typeof members)[0]];
  const joiner = await signUp('pending');
  const invite = await call('POST', `/families/${familyId}/invites`, { token: admin.token });
  await call('POST', `/invites/${invite.body.invite.code}`, { token: joiner.token });
  return { familyId, admin, joiner };
}

describe('a member still waiting to be let in', () => {
  it('cannot be assigned a todo or given a budget', async () => {
    const { familyId, admin, joiner } = await withPending();
    const { body } = await call('POST', `/families/${familyId}/todos/lists`, {
      token: admin.token,
      body: { name: 'Chores', personal: false },
    });
    const todo = await call('POST', `/families/${familyId}/todos`, {
      token: admin.token,
      body: { listId: body.list.id, title: 'Sweep', assigneeId: joiner.user.id },
    });
    expect(todo.status).toBe(400);

    const budget = await call('PUT', `/families/${familyId}/expenses/budgets`, {
      token: admin.token,
      body: { userId: joiner.user.id, limitCents: 10000 },
    });
    expect(budget.status).toBe(400);
  });

  it('sees no expenses or todos of the family', async () => {
    const { familyId, joiner } = await withPending();
    expect(
      (await call('GET', `/families/${familyId}/expenses`, { token: joiner.token })).status,
    ).toBe(404);
    expect((await call('GET', `/families/${familyId}/todos`, { token: joiner.token })).status).toBe(
      404,
    );
  });
});

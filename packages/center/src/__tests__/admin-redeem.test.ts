import { describe, expect, it } from 'vitest';

import { admin, operatorToken } from './admin.fixture';
import { call, signUp } from './api.fixture';

describe('redeeming the reserved family code', () => {
  it('creates the one family for the first person, who owns it; others join it', async () => {
    const token = await operatorToken();
    const reserved = await admin('POST', '/families', { token, body: { name: 'Rahman family' } });
    const code = reserved.body.invite.code as string;

    const preview = await call('GET', `/invites/${code}`);
    expect(preview.body.family).toMatchObject({ name: 'Rahman family', memberCount: 0 });

    const owner = await signUp('owner');
    const redeemed = await call('POST', `/invites/${code}`, { token: owner.token });
    expect(redeemed.body).toEqual({ familyId: reserved.body.familyId, status: 'active' });
    const mine = await call('GET', '/families', { token: owner.token });
    expect(mine.body.families[0]).toMatchObject({
      id: reserved.body.familyId,
      name: 'Rahman family',
      role: 'admin',
    });

    // Spent: a second person can't use it.
    const late = await signUp('late');
    expect((await call('POST', `/invites/${code}`, { token: late.token })).status).toBe(404);

    // The admin's next invite is a normal one into the same family.
    const next = await admin('POST', '/families', { token, body: { name: 'Ignored' } });
    expect(next.body.familyId).toBe(reserved.body.familyId);
    const joined = await call('POST', `/invites/${next.body.invite.code}`, { token: late.token });
    expect(joined.body).toEqual({ familyId: reserved.body.familyId, status: 'pending' });
  });
});

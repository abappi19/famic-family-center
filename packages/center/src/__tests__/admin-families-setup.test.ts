import { describe, expect, it } from 'vitest';

import { admin, SETUP_TOKEN } from './admin.fixture';
import { call, signUp } from './api.fixture';

describe('owner invite with the setup token (the deploy CLI)', () => {
  it('reserves it with the right token, refuses a wrong one, and 409s once a family exists', async () => {
    const wrong = await admin('POST', '/families', { body: { name: 'Home', setupToken: 'nope' } });
    expect(wrong.status).toBe(401);

    const none = await admin('POST', '/families', { body: { name: 'Home' } });
    expect(none.status).toBe(401);

    const first = await admin('POST', '/families', {
      body: { name: 'Home', setupToken: SETUP_TOKEN },
    });
    expect(first.status).toBe(200);
    expect(first.body.invite.link).toContain(`&i=${first.body.invite.code}`);

    const owner = await signUp('cliowner');
    const redeemed = await call('POST', `/invites/${first.body.invite.code}`, {
      token: owner.token,
    });
    expect(redeemed.body).toEqual({ familyId: first.body.familyId, status: 'active' });

    const after = await admin('POST', '/families', {
      body: { name: 'Home', setupToken: SETUP_TOKEN },
    });
    expect(after.status).toBe(409);
  });
});

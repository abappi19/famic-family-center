import { describe, expect, it } from 'vitest';

import { admin, operatorToken } from './admin.fixture';
import { signUp, call } from './api.fixture';

describe('admin family invite', () => {
  it('reserves the one family, then keeps inviting into it', async () => {
    const token = await operatorToken();
    const first = await admin('POST', '/families', { token, body: { name: 'Rahman family' } });
    expect(first.status).toBe(200);
    expect(first.body.invite.link).toContain('/join?f=');
    expect(first.body.invite.link).toContain(`&i=${first.body.invite.code}`);

    const second = await admin('POST', '/families', { token, body: { name: 'Other' } });
    expect(second.body).toEqual(first.body);

    // Once a family exists, the invite is a normal one into it.
    const owner = await signUp('owner');
    const created = await call('POST', '/families', { token: owner.token, body: { name: 'Real' } });
    const third = await admin('POST', '/families', { token, body: { name: 'Again' } });
    expect(third.body.familyId).toBe(created.body.family.id);
    expect(third.body.invite.code).not.toBe(first.body.invite.code);
  });
});

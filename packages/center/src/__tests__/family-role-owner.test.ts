import { describe, expect, it } from 'vitest';

import { call } from './api.fixture';
import { makeFamily } from './family.fixture';

const role = (familyId: string, userId: string, token: string, to: string) =>
  call('PATCH', `/families/${familyId}/members/${userId}`, { token, body: { role: to } });

describe('owner-only admin roles', () => {
  it('lets only the owner grant or revoke admin and delete the family', async () => {
    const { familyId, members } = await makeFamily(3);
    const [owner, a, b] = members as [
      (typeof members)[0],
      (typeof members)[0],
      (typeof members)[0],
    ];
    await role(familyId, a.user.id, owner.token, 'admin');

    // An admin (not the owner) moves members and children, but not admins.
    expect((await role(familyId, b.user.id, a.token, 'child')).status).toBe(200);
    expect((await role(familyId, b.user.id, a.token, 'member')).status).toBe(200);
    expect((await role(familyId, b.user.id, a.token, 'admin')).status).toBe(403);
    expect((await role(familyId, owner.user.id, a.token, 'member')).status).toBe(403);
    expect((await role(familyId, a.user.id, a.token, 'member')).status).toBe(403);
    expect((await call('DELETE', `/families/${familyId}`, { token: a.token })).status).toBe(403);

    // The owner can't demote themselves, only hand ownership over.
    expect((await role(familyId, owner.user.id, owner.token, 'member')).status).toBe(409);
    expect((await role(familyId, b.user.id, owner.token, 'admin')).status).toBe(200);
    expect((await call('DELETE', `/families/${familyId}`, { token: owner.token })).status).toBe(
      200,
    );
  });
});

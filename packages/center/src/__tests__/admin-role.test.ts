import { describe, expect, it } from 'vitest';

import { admin, operatorToken } from './admin.fixture';
import { call } from './api.fixture';
import { makeFamily } from './family.fixture';

const role = (familyId: string, userId: string, token: string, to: string) =>
  call('PATCH', `/families/${familyId}/members/${userId}`, {
    token,
    body: { role: to },
  });

describe('admin by role', () => {
  it('admits an admin session and the operator token, and refuses members and strangers', async () => {
    const op = await operatorToken();
    expect((await admin('GET', '/meta')).body.claimed).toBe(false);
    const { familyId, members } = await makeFamily(3);
    const [owner, other, third] = members as [
      (typeof members)[0],
      (typeof members)[0],
      (typeof members)[0],
    ];
    expect((await admin('GET', '/meta')).body.claimed).toBe(true);

    expect((await admin('GET', '/settings')).status).toBe(401);
    expect((await admin('GET', '/settings', { token: 'made-up' })).status).toBe(401);
    expect((await admin('GET', '/settings', { token: op })).status).toBe(200);
    expect((await admin('GET', '/settings', { token: owner.token })).status).toBe(200);
    expect(
      (
        await admin('PATCH', '/settings', {
          token: owner.token,
          body: { name: 'Mine' },
        })
      ).status,
    ).toBe(200);

    // A member is a member: no admin API, no role changes.
    expect((await admin('GET', '/health', { token: other.token })).status).toBe(403);
    expect((await role(familyId, third.user.id, other.token, 'child')).status).toBe(403);

    // The owner grants admin; that opens the admin API.
    expect((await role(familyId, other.user.id, owner.token, 'admin')).status).toBe(200);
    expect((await admin('GET', '/health', { token: other.token })).status).toBe(200);
    expect((await admin('GET', '/health', { token: third.token })).status).toBe(403);

    // The owner revokes it, and the same session is a member again.
    expect((await role(familyId, other.user.id, owner.token, 'member')).status).toBe(200);
    expect((await admin('GET', '/health', { token: other.token })).status).toBe(403);
  });

  it('refuses the admin of a second family: only the center’s first family has center admins', async () => {
    const first = await makeFamily(1);
    const second = await makeFamily(1);
    expect(first.members).toHaveLength(1);
    expect((await admin('GET', '/health', { token: second.members[0]!.token })).status).toBe(403);
    expect((await admin('GET', '/settings', { token: second.members[0]!.token })).status).toBe(403);
  });

  it('has no slug route', async () => {
    const { members } = await makeFamily(1);
    const reply = await admin('POST', '/slug', {
      token: members[0]!.token,
      body: { slug: 'home' },
    });
    expect(reply.status).toBe(404);
  });
});

import { afterEach, describe, expect, it } from 'vitest';

import { DEFAULT_SETTINGS, updateSettings } from '../services/center-settings.service';
import { call, signUp } from './api.fixture';
import { makeFamily } from './family.fixture';
import { googleToken, useFakeGoogle } from './google.fixture';

useFakeGoogle();

afterEach(() => updateSettings({ maxMembers: DEFAULT_SETTINGS.maxMembers }));

const invite = async (token: string, familyId: string, email?: string) =>
  (await call('POST', `/families/${familyId}/invites`, { token, body: email ? { email } : {} }))
    .body.invite.code as string;

/** A family of two (one admin, one member), with room for exactly `maxMembers` set to 2. */
async function fullFamily() {
  const { familyId, members } = await makeFamily(2);
  await updateSettings({ maxMembers: 2 });
  return { familyId, admin: members[0]! };
}

describe('the center’s member limit', () => {
  it('refuses an invite join to a full family and leaves the invite unspent', async () => {
    const { familyId, admin } = await fullFamily();
    const code = await invite(admin.token, familyId);
    const joiner = await signUp('late');
    const refused = await call('POST', `/invites/${code}`, { token: joiner.token });
    expect(refused.status).toBe(403);
    expect(refused.body.code).toBe('family-full');

    await updateSettings({ maxMembers: 3 });
    const joined = await call('POST', `/invites/${code}`, { token: joiner.token });
    expect(joined.body).toEqual({ familyId, status: 'pending' });
  });

  it('refuses to approve a join request into a full family, and counts active members only', async () => {
    const { familyId, members } = await makeFamily(1);
    await updateSettings({ maxMembers: 2 });
    const [admin] = members as [(typeof members)[0]];
    const first = await signUp('one');
    const second = await signUp('two');
    // Two waiting at once: pending members don't use up a place.
    for (const joiner of [first, second]) {
      const code = await invite(admin.token, familyId);
      expect((await call('POST', `/invites/${code}`, { token: joiner.token })).status).toBe(200);
    }
    const approve = (id: string) =>
      call('PATCH', `/families/${familyId}/members/${id}`, {
        token: admin.token,
        body: { status: 'active' },
      });
    expect((await approve(first.user.id)).status).toBe(200);
    const full = await approve(second.user.id);
    expect(full.status).toBe(403);
    expect(full.body.code).toBe('family-full');
  });

  it('refuses an email-locked invite to a full family, on Google sign-in', async () => {
    const { familyId, admin } = await fullFamily();
    const email = 'locked-full@example.com';
    const code = await invite(admin.token, familyId, email);
    const kid = await call('POST', '/auth/google', {
      body: { idToken: googleToken({ sub: 'sub-locked-full', email }) },
    });
    const refused = await call('POST', `/invites/${code}`, { token: kid.body.token });
    expect(refused.status).toBe(403);
    expect(refused.body.code).toBe('family-full');

    await updateSettings({ maxMembers: 3 });
    const joined = await call('POST', `/invites/${code}`, { token: kid.body.token });
    expect(joined.body).toEqual({ familyId, status: 'active' });
  });
});

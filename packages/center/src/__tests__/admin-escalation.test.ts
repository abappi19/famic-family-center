import { afterEach, describe, expect, it } from 'vitest';

import { DEFAULT_SETTINGS, updateSettings } from '../services/center-settings.service';
import { admin, operatorToken } from './admin.fixture';
import { call, signUp } from './api.fixture';
import { googleToken, useFakeGoogle } from './google.fixture';

useFakeGoogle();

const newFamily = (token: string) => call('POST', '/families', { token, body: { name: 'Mine' } });

let counter = 0;
const signUpWith = (invite?: string) => {
  counter += 1;
  return call('POST', '/auth/google', {
    body: {
      idToken: googleToken({ sub: `esc-${counter}`, email: `esc${counter}@example.com` }),
      invite,
    },
  });
};

afterEach(async () => {
  const { signup, createFamily, families } = DEFAULT_SETTINGS;
  await updateSettings({ signup, createFamily, families });
});

// One database per file, so the order matters: the first test runs on a center with no family.
describe('center admin and family creation', () => {
  it('leaves the first family to the owner invite while it waits', async () => {
    const token = await operatorToken();
    const reserved = await admin('POST', '/families', { token, body: { name: 'Rahman family' } });
    const code = reserved.body.invite.code as string;

    const squatter = await signUp('squat');
    expect((await newFamily(squatter.token)).status).toBe(403);

    const owner = await signUp('owner');
    const redeemed = await call('POST', `/invites/${code}`, { token: owner.token });
    expect(redeemed.body).toEqual({ familyId: reserved.body.familyId, status: 'active' });
    expect((await admin('GET', '/settings', { token: owner.token })).status).toBe(200);
  });

  it('gives a stranger who makes their own family no center admin', async () => {
    const stranger = await signUp('stranger');
    expect((await newFamily(stranger.token)).status).toBe(200);
    expect((await admin('GET', '/settings', { token: stranger.token })).status).toBe(403);
    expect((await admin('GET', '/usage', { token: stranger.token })).status).toBe(403);
    const patch = await admin('PATCH', '/settings', {
      token: stranger.token,
      body: { retentionDays: 1 },
    });
    expect(patch.status).toBe(403);
    const invite = await admin('POST', '/families', {
      token: stranger.token,
      body: { name: 'Theirs' },
    });
    expect(invite.status).toBe(403);
  });

  it('keeps to one family, or to the operator, when the owner says so', async () => {
    await updateSettings({ families: 'single' });
    expect((await newFamily((await signUp('single')).token)).status).toBe(403);

    await updateSettings({ families: 'multi', createFamily: 'operator' });
    expect((await newFamily((await signUp('op')).token)).status).toBe(403);
  });

  it('takes sign-ups only with an invite on an invite-only center', async () => {
    const token = await operatorToken();
    const { body } = await admin('POST', '/families', { token, body: { name: 'Ignored' } });
    await updateSettings({ signup: 'invite' });

    expect((await signUpWith()).status).toBe(403);
    expect((await signUpWith('NOTACODE00')).status).toBe(403);
    const joiner = await signUpWith(body.invite.code);
    expect(joiner.status).toBe(200);
    const joined = await call('POST', `/invites/${body.invite.code}`, { token: joiner.body.token });
    expect(joined.body).toMatchObject({ status: 'pending' });

    await updateSettings({ signup: 'open' });
    expect((await signUpWith()).status).toBe(200);
  });
});

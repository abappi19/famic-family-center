import { afterEach, describe, expect, it } from 'vitest';

import { BUDGETS } from '../services/rate-budget.const';
import { DEFAULT_SETTINGS, updateSettings } from '../services/center-settings.service';
import { call, registerDevice, signUp } from './api.fixture';
import { googleToken, useFakeGoogle } from './google.fixture';

useFakeGoogle();

afterEach(() => updateSettings({ signup: DEFAULT_SETTINGS.signup }));

let counter = 0;
/** A fresh Google account each call, unless `sub` is given. */
const google = (claims: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => {
  counter += 1;
  return call('POST', '/auth/google', {
    body: {
      idToken: googleToken({ sub: `sub-${counter}`, email: `g${counter}@example.com`, ...claims }),
      ...extra,
    },
  });
};

describe('POST /auth/google', () => {
  it('creates the member from the token, then signs the same account in again', async () => {
    const first = await google({ sub: 'sub-ana', email: 'Ana.R@Example.com', name: 'Ana Rahman' });
    expect(first.status).toBe(200);
    expect(first.body.token).toEqual(expect.any(String));
    expect(first.body.user).toMatchObject({
      fullName: 'Ana Rahman',
      email: 'ana.r@example.com',
      googleSub: 'sub-ana',
    });
    expect(first.body.user.passwordHash).toBeUndefined();
    // Hidden: random, nothing from the email.
    expect(first.body.user.username).toMatch(/^g_[0-9a-f]{18}$/);

    const again = await google({ sub: 'sub-ana', email: 'ana.r@example.com' });
    expect(again.status).toBe(200);
    expect(again.body.user.id).toBe(first.body.user.id);

    const me = await call('GET', '/me', { token: again.body.token });
    expect(me.body.user.email).toBe('ana.r@example.com');
    await registerDevice(again.body.token);
    const exported = await call('GET', '/me/export', { token: again.body.token });
    expect(exported.body.user.email).toBe('ana.r@example.com');
  });

  it('never matches by email: another Google account with a taken email is a 409', async () => {
    await google({ sub: 'sub-one', email: 'shared@example.com' });
    const other = await google({ sub: 'sub-two', email: 'shared@example.com' });
    expect(other.status).toBe(409);
  });

  it('can’t log in with a password as a Google member', async () => {
    const { body } = await google();
    const login = await call('POST', '/auth/login', {
      body: { username: body.user.username, password: '!' },
    });
    expect(login.status).toBe(401);
  });

  it('records consent the way sign-up does', async () => {
    const { body } = await google({}, { adult: true, policyVersion: '2026-12' });
    expect(body.user).toMatchObject({ policyVersion: '2026-12', declaredMinor: false });
    const minor = await google({}, { adult: false });
    expect(minor.body.user.declaredMinor).toBe(true);
  });

  it('creates members on an invite-only center only with a live invite', async () => {
    const owner = await signUp('gowner');
    const family = await call('POST', '/families', { token: owner.token, body: { name: 'G' } });
    const invite = await call('POST', `/families/${family.body.family.id}/invites`, {
      token: owner.token,
    });
    const member = await google({ sub: 'sub-before' });
    await updateSettings({ signup: 'invite' });

    expect((await google()).status).toBe(403);
    expect((await google({}, { invite: 'NOTACODE00' })).status).toBe(403);
    expect((await google({}, { invite: invite.body.invite.code })).status).toBe(200);
    // Someone already here still signs in.
    expect((await google({ sub: 'sub-before' })).body.user.id).toBe(member.body.user.id);
  });

  it('is 20 a minute per address, and bad tokens lock the address', async () => {
    const ip = '10.66.0.1';
    for (let i = 0; i < BUDGETS['google-fail-ip'].limit; i++) {
      const bad = await call('POST', '/auth/google', { ip, body: { idToken: 'a.b.c' } });
      expect(bad.status).toBe(401);
    }
    const locked = await call('POST', '/auth/google', { ip, body: { idToken: googleToken() } });
    expect(locked.status).toBe(429);
  });
});

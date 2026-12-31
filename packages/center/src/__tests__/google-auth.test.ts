import { afterEach, describe, expect, it } from 'vitest';

import { deleteAccount } from '../services/account.service';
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

  it('forgets the Google account when the member is deleted', async () => {
    const first = await google({ sub: 'sub-gone', email: 'gone@example.com' });
    await deleteAccount(first.body.user.id);
    // The tombstone keeps neither, so the same Google account starts over as someone new.
    const again = await google({ sub: 'sub-gone', email: 'gone@example.com' });
    expect(again.status).toBe(200);
    expect(again.body.user.id).not.toBe(first.body.user.id);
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

describe('invites locked to an email', () => {
  let n = 0;
  const setup = async () => {
    n += 1;
    const email = `kid${n}@example.com`;
    const owner = await signUp('lockowner');
    const family = await call('POST', '/families', { token: owner.token, body: { name: 'Lock' } });
    const familyId = family.body.family.id as string;
    const invite = await call('POST', `/families/${familyId}/invites`, {
      token: owner.token,
      body: { email: email.replace('kid', 'Kid') },
    });
    return {
      owner,
      familyId,
      email,
      code: invite.body.invite.code as string,
      invite: invite.body.invite,
    };
  };

  it('stores the address lowercase and the admin sees it in the list', async () => {
    const { owner, familyId, invite, email } = await setup();
    expect(invite.email).toBe(email);
    const list = await call('GET', `/families/${familyId}/invites`, { token: owner.token });
    expect(list.body.invites[0].email).toBe(email);
  });

  it('refuses an address that isn’t one', async () => {
    const owner = await signUp('lockbad');
    const family = await call('POST', '/families', { token: owner.token, body: { name: 'B' } });
    const res = await call('POST', `/families/${family.body.family.id}/invites`, {
      token: owner.token,
      body: { email: 'not an email' },
    });
    expect(res.status).toBe(400);
  });

  it('previews with only emailLocked, never the address', async () => {
    const { code, email } = await setup();
    const preview = await call('GET', `/invites/${code}`);
    expect(preview.body.emailLocked).toBe(true);
    expect(JSON.stringify(preview.body)).not.toContain(email);
  });

  it('joins the matching Google account at once, with no approval', async () => {
    const { owner, familyId, code, email } = await setup();
    const kid = await google({ email, name: 'Kid' });
    const joined = await call('POST', `/invites/${code}`, { token: kid.body.token });
    expect(joined.body).toEqual({ familyId, status: 'active' });
    const members = await call('GET', `/families/${familyId}/members`, { token: owner.token });
    expect(members.body.members.map((m: { id: string }) => m.id)).toContain(kid.body.user.id);
    // Members never see each other's email.
    expect(JSON.stringify(members.body)).not.toContain(email);
  });

  it('answers another account 403 invite-email and leaves the invite unspent', async () => {
    const { familyId, code, email } = await setup();
    const other = await google({ email: 'someone@example.com' });
    const wrong = await call('POST', `/invites/${code}`, { token: other.body.token });
    expect(wrong.status).toBe(403);
    expect(wrong.body.code).toBe('invite-email');
    const password = await signUp('lockpw');
    expect((await call('POST', `/invites/${code}`, { token: password.token })).status).toBe(403);

    const kid = await google({ email });
    const joined = await call('POST', `/invites/${code}`, { token: kid.body.token });
    expect(joined.body).toEqual({ familyId, status: 'active' });
  });

  it('on an invite-only center, creates only the matching Google account', async () => {
    const { code, email } = await setup();
    await updateSettings({ signup: 'invite' });
    const other = await google({ email: 'stranger@example.com' }, { invite: code });
    expect(other.status).toBe(403);
    expect(other.body.code).toBe('invite-email');
    expect((await google({ email }, { invite: code })).status).toBe(200);
  });

  it('keeps plain invites as they were: pending until an admin approves', async () => {
    const owner = await signUp('plain');
    const family = await call('POST', '/families', { token: owner.token, body: { name: 'P' } });
    const invite = await call('POST', `/families/${family.body.family.id}/invites`, {
      token: owner.token,
    });
    expect(invite.body.invite.email).toBeNull();
    const preview = await call('GET', `/invites/${invite.body.invite.code}`);
    expect(preview.body.emailLocked).toBeUndefined();
    const joiner = await google();
    const joined = await call('POST', `/invites/${invite.body.invite.code}`, {
      token: joiner.body.token,
    });
    expect(joined.body.status).toBe('pending');
  });
});

const link = (token: string, claims: Record<string, unknown>) =>
  call('PUT', '/me/google', { token, body: { idToken: googleToken(claims) } });

describe('PUT /me/google', () => {
  it('links Google to a password account, which then signs in with Google', async () => {
    const pw = await signUp('linker');
    const linked = await link(pw.token, { sub: 'sub-linker', email: 'Linker@Example.com' });
    expect(linked.status).toBe(200);
    expect(linked.body.user).toMatchObject({
      googleSub: 'sub-linker',
      email: 'linker@example.com',
    });
    expect(linked.body.user.emailVerifiedAt).toBeTruthy();

    const viaGoogle = await google({ sub: 'sub-linker', email: 'linker@example.com' });
    expect(viaGoogle.body.user.id).toBe(pw.user.id);
    // The password still works in this phase.
    const login = await call('POST', '/auth/login', {
      body: { username: pw.username, password: 'correct horse' },
    });
    expect(login.status).toBe(200);
    // Linking the same account again is fine.
    expect((await link(pw.token, { sub: 'sub-linker', email: 'linker@example.com' })).status).toBe(
      200,
    );
  });

  it('refuses a Google account another member holds, and a second Google account', async () => {
    await google({ sub: 'sub-held', email: 'held@example.com' });
    const pw = await signUp('thief');
    const taken = await link(pw.token, { sub: 'sub-held', email: 'held@example.com' });
    expect(taken.status).toBe(409);
    expect(JSON.stringify(taken.body)).not.toContain('held@example.com');

    await link(pw.token, { sub: 'sub-thief', email: 'thief@example.com' });
    expect((await link(pw.token, { sub: 'sub-thief-2', email: 'thief2@example.com' })).status).toBe(
      409,
    );
  });

  it('refuses a bad token with 401 and is 5 a minute per user', async () => {
    const pw = await signUp('linkrate');
    expect((await link(pw.token, { aud: 'someone-else' })).status).toBe(401);
    for (let i = 1; i < BUDGETS['google-link'].limit; i++) await link(pw.token, { aud: 'x' });
    expect((await link(pw.token, {})).status).toBe(429);
  });
});

const del = (token: string, body: Record<string, unknown>) =>
  call('DELETE', '/me', { token, body });

describe('DELETE /me for a Google member', () => {
  it('deletes with a fresh Google token from the same account', async () => {
    const { body } = await google({ sub: 'sub-deleter', email: 'deleter@example.com' });
    // No password to give.
    expect((await del(body.token, { password: '!' })).status).toBe(403);
    expect((await del(body.token, {})).status).toBe(403);
    const deleted = await del(body.token, {
      idToken: googleToken({ sub: 'sub-deleter', email: 'deleter@example.com' }),
    });
    expect(deleted).toEqual({ status: 200, body: { ok: true } });
    expect((await call('GET', '/me', { token: body.token })).status).toBe(401);
  });

  it('refuses a stale, replayed or other account’s token with 403, keeping the session', async () => {
    const { body } = await google({ sub: 'sub-keeper', email: 'keeper@example.com' });
    const claims = { sub: 'sub-keeper', email: 'keeper@example.com' };
    const stale = googleToken({ ...claims, iat: Math.floor(Date.now() / 1000) - 11 * 60 });
    expect((await del(body.token, { idToken: stale })).status).toBe(403);

    const replayed = googleToken(claims);
    // Spent once by a sign-in, so it can't delete afterwards.
    await call('POST', '/auth/google', { body: { idToken: replayed } });
    expect((await del(body.token, { idToken: replayed })).status).toBe(403);

    const other = googleToken({ sub: 'sub-not-keeper', email: 'other@example.com' });
    expect((await del(body.token, { idToken: other })).status).toBe(403);
    expect((await call('GET', '/me', { token: body.token })).status).toBe(200);
  });

  it('leaves password members on their password, and a token can’t stand in for it', async () => {
    const pw = await signUp('pwdelete');
    expect((await del(pw.token, { idToken: googleToken() })).status).toBe(403);
    expect((await del(pw.token, { password: 'wrong' })).status).toBe(403);
    expect((await del(pw.token, { password: 'correct horse' })).status).toBe(200);
  });
});

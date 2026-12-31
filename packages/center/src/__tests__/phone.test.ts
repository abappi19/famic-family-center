import { generateKeyPairSync, sign } from 'node:crypto';

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  FIREBASE_JWKS_URL,
  FIREBASE_PROJECT_ID,
  verifyPhoneToken,
} from '../services/firebase-token.service';
import { clearJwksCache } from '../services/jwks.service';
import { call, signUp } from './api.fixture';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const KID = 'test-kid';

const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');

/** A Firebase ID token signed with the test key, with any claim overridden. */
function idToken(overrides: Record<string, unknown> = {}, kid = KID) {
  const now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: 'RS256', kid, typ: 'JWT' });
  const body = b64({
    aud: FIREBASE_PROJECT_ID,
    iss: `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`,
    sub: 'firebase-uid',
    iat: now - 10,
    exp: now + 3600,
    phone_number: '+15550100001',
    ...overrides,
  });
  const signature = sign('sha256', Buffer.from(`${head}.${body}`), privateKey).toString(
    'base64url',
  );
  return `${head}.${body}.${signature}`;
}

const realFetch = globalThis.fetch;
beforeAll(() => {
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: KID, alg: 'RS256', use: 'sig' };
  vi.stubGlobal('fetch', async (url: string | URL | Request, init?: RequestInit) =>
    String(url) === FIREBASE_JWKS_URL
      ? Response.json({ keys: [jwk] }, { headers: { 'cache-control': 'max-age=3600' } })
      : realFetch(url, init),
  );
});
afterAll(() => vi.unstubAllGlobals());
beforeEach(clearJwksCache);

const verify = (token: string, idTokenValue: string) =>
  call('PUT', '/me/phone', { token, body: { idToken: idTokenValue } });

describe('phone verification', () => {
  it('stores the number from a valid token and shows it on /me, then removes it', async () => {
    const me = await signUp('phone');
    const res = await verify(me.token, idToken({ phone_number: '+15550100002' }));
    expect(res.status).toBe(200);
    expect(res.body.phone).toBe('+15550100002');

    const mine = await call('GET', '/me', { token: me.token });
    expect(mine.body.user.phone).toBe('+15550100002');
    expect(mine.body.user.phoneVerifiedAt).toBeTruthy();

    expect((await call('DELETE', '/me/phone', { token: me.token })).status).toBe(200);
    const after = await call('GET', '/me', { token: me.token });
    expect(after.body.user.phone).toBeNull();
    expect(after.body.user.phoneVerifiedAt).toBeNull();
  });

  it.each([
    ['another project', { aud: 'other-app' }],
    ['another issuer', { iss: 'https://securetoken.google.com/other-app' }],
    ['an expired token', { exp: Math.floor(Date.now() / 1000) - 3600 }],
    ['no phone number', { phone_number: undefined }],
  ])('rejects %s with 401', async (_, overrides) => {
    const me = await signUp('phone');
    expect((await verify(me.token, idToken(overrides))).status).toBe(401);
  });

  it('rejects a bad signature or an unknown key with 401', async () => {
    const me = await signUp('phone');
    const [head, , sig] = idToken().split('.');
    const forged = `${head}.${b64({ phone_number: '+15550100009' })}.${sig}`;
    expect((await verify(me.token, forged)).status).toBe(401);
    expect((await verify(me.token, idToken({}, 'unknown-kid'))).status).toBe(401);
    expect((await verify(me.token, 'not-a-jwt')).status).toBe(401);
  });

  it('fetches the keys once for a burst of made-up key ids', async () => {
    const fetched = vi.spyOn(globalThis, 'fetch');
    for (let i = 0; i < 5; i++) await verifyPhoneToken(idToken({}, `made-up-${i}`)).catch(() => {});
    expect(fetched.mock.calls.filter(([url]) => String(url) === FIREBASE_JWKS_URL)).toHaveLength(1);
    fetched.mockRestore();
  });

  it('refuses a number already verified on another account with 409', async () => {
    const first = await signUp('phone');
    const second = await signUp('phone');
    const token = idToken({ phone_number: '+15550100003' });
    expect((await verify(first.token, token)).status).toBe(200);
    expect((await verify(second.token, token)).status).toBe(409);
    // Re-verifying the same number on the same account is fine.
    expect((await verify(first.token, token)).status).toBe(200);
  });

  it('is rate limited', async () => {
    const me = await signUp('phone');
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) statuses.push((await verify(me.token, 'not-a-jwt')).status);
    expect(statuses.slice(0, 5)).toEqual([401, 401, 401, 401, 401]);
    expect(statuses[5]).toBe(429);
  });

  it('shows the number to the family and only the badge to people waiting to join', async () => {
    const owner = await signUp('phone');
    const family = await call('POST', '/families', {
      token: owner.token,
      body: { name: 'Phones', currency: 'usd' },
    });
    const familyId = family.body.family.id as string;
    const joiner = await signUp('phone');
    await verify(joiner.token, idToken({ phone_number: '+15550100004' }));
    const invite = await call('POST', `/families/${familyId}/invites`, { token: owner.token });
    await call('POST', `/invites/${invite.body.invite.code}`, { token: joiner.token });

    const pending = await call('GET', `/families/${familyId}`, { token: owner.token });
    const waiting = pending.body.pending.find((m: { id: string }) => m.id === joiner.user.id);
    expect(waiting.phone).toBeNull();
    expect(waiting.phoneVerifiedAt).toBeTruthy();

    await call('PATCH', `/families/${familyId}/members/${joiner.user.id}`, {
      token: owner.token,
      body: { status: 'active' },
    });
    const active = await call('GET', `/families/${familyId}`, { token: owner.token });
    const member = active.body.members.find((m: { id: string }) => m.id === joiner.user.id);
    expect(member.phone).toBe('+15550100004');
  });
});

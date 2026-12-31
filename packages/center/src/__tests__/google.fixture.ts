import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';

import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, vi } from 'vitest';

// The app registers the default drivers (memory kv, env keys).
// oxlint-disable-next-line import/no-unassigned-import
import './app.fixture';
import { call } from './api.fixture';
import { db } from '../db/client';
import { users } from '../db/schema';
import { centerKeyFrom } from '../drivers/keys/env-keys.driver';
import { GOOGLE_JWKS_URL } from '../services/google-token.service';
import { clearJwksCache } from '../services/jwks.service';

export const CLIENT_ID = 'test-client.apps.googleusercontent.com';
const SEED = randomBytes(32).toString('base64url');
export const CENTER_ID = centerKeyFrom(SEED).centerId;

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const KID = 'google-test-kid';
const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');

/** Deletes a member made by `signUp`, giving it a Google account first, as a Google member has. */
export async function deleteMe(member: { token: string; user: Record<string, any> }) {
  const sub = `sub-${member.user.id}`;
  await db.update(users).set({ googleSub: sub }).where(eq(users.id, member.user.id));
  return call('DELETE', '/me', { token: member.token, body: { idToken: googleToken({ sub }) } });
}

export const nonceFor = (centerId = CENTER_ID) =>
  `famic1.${centerId}.${randomBytes(16).toString('base64url')}`;

/** A Google ID token signed with the fake key, for this center, with any claim overridden. */
export function googleToken(overrides: Record<string, unknown> = {}) {
  const now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: 'RS256', kid: KID, typ: 'JWT' });
  const body = b64({
    aud: CLIENT_ID,
    iss: 'https://accounts.google.com',
    sub: 'google-sub-1',
    iat: now - 10,
    exp: now + 3600,
    email: 'ana@example.com',
    email_verified: true,
    name: 'Ana Rahman',
    nonce: nonceFor(),
    ...overrides,
  });
  const signature = sign('sha256', Buffer.from(`${head}.${body}`), privateKey).toString(
    'base64url',
  );
  return `${head}.${body}.${signature}`;
}

/** Google's JWKS answered by the fake key, the test client ID accepted and the center keyed. */
export function useFakeGoogle() {
  const realFetch = globalThis.fetch;
  beforeAll(() => {
    const jwk = { ...publicKey.export({ format: 'jwk' }), kid: KID, alg: 'RS256', use: 'sig' };
    vi.stubGlobal('fetch', async (url: string | URL | Request, init?: RequestInit) =>
      String(url) === GOOGLE_JWKS_URL
        ? Response.json({ keys: [jwk] }, { headers: { 'cache-control': 'max-age=3600' } })
        : realFetch(url, init),
    );
    process.env.GOOGLE_CLIENT_IDS = CLIENT_ID;
    process.env.FAMIC_CENTER_KEY = SEED;
  });
  afterAll(() => {
    vi.unstubAllGlobals();
    delete process.env.GOOGLE_CLIENT_IDS;
    delete process.env.FAMIC_CENTER_KEY;
  });
  beforeEach(clearJwksCache);
}

import { describe, expect, it } from 'vitest';

import { GOOGLE_CLIENT_ID } from '../services/firebase-token.service';
import { verifyGoogleToken } from '../services/google-token.service';
import { CLIENT_ID, googleToken, nonceFor, useFakeGoogle } from './google.fixture';

useFakeGoogle();

const statusOf = (promise: Promise<unknown>) =>
  promise.then(
    () => 200,
    (error: { status: number }) => error.status,
  );

describe('Google ID token check', () => {
  it('returns the identity, with the email lowercased', async () => {
    const identity = await verifyGoogleToken(googleToken({ email: 'Ana@Example.com' }));
    expect(identity).toEqual({ sub: 'google-sub-1', email: 'ana@example.com', name: 'Ana Rahman' });
  });

  it.each([
    ['another client ID', { aud: 'other.apps.googleusercontent.com' }],
    ['another issuer', { iss: 'https://evil.example.com' }],
    ['an expired token', { exp: Math.floor(Date.now() / 1000) - 3600 }],
    ['a token issued in the future', { iat: Math.floor(Date.now() / 1000) + 600 }],
    ['a token older than 10 minutes', { iat: Math.floor(Date.now() / 1000) - 11 * 60 }],
    ['an unverified email', { email_verified: false }],
    ['no email', { email: undefined }],
    ['no nonce', { nonce: undefined }],
    ['a nonce for another center', { nonce: nonceFor('c_someothercenter00000') }],
    ['a nonce with no random part', { nonce: nonceFor().replace(/\.[^.]+$/, '.') }],
  ])('rejects %s with 401', async (_, overrides) => {
    expect(await statusOf(verifyGoogleToken(googleToken(overrides)))).toBe(401);
  });

  it('accepts the bare issuer Google also uses', async () => {
    await expect(
      verifyGoogleToken(googleToken({ iss: 'accounts.google.com' })),
    ).resolves.toBeTruthy();
  });

  it('spends the nonce: the same token a second time is a 401', async () => {
    const token = googleToken();
    await verifyGoogleToken(token);
    expect(await statusOf(verifyGoogleToken(token))).toBe(401);
  });

  it('rejects a bad signature with 401', async () => {
    const [head, body] = googleToken().split('.');
    const forged = googleToken({ sub: 'someone-else' }).split('.')[2];
    expect(await statusOf(verifyGoogleToken(`${head}.${body}.${forged}`))).toBe(401);
  });

  it("accepts famic's own client ID when GOOGLE_CLIENT_IDS is unset", async () => {
    const saved = process.env.GOOGLE_CLIENT_IDS;
    delete process.env.GOOGLE_CLIENT_IDS;
    try {
      expect(await statusOf(verifyGoogleToken(googleToken({ aud: GOOGLE_CLIENT_ID })))).toBe(200);
      expect(await statusOf(verifyGoogleToken(googleToken()))).toBe(401);
    } finally {
      process.env.GOOGLE_CLIENT_IDS = saved ?? CLIENT_ID;
    }
  });

  it('is off with an empty client ID list: 403', async () => {
    const saved = process.env.GOOGLE_CLIENT_IDS;
    process.env.GOOGLE_CLIENT_IDS = ',';
    try {
      expect(await statusOf(verifyGoogleToken(googleToken()))).toBe(403);
    } finally {
      process.env.GOOGLE_CLIENT_IDS = saved ?? CLIENT_ID;
    }
  });
});

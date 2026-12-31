import { generateKeyPairSync, verify } from 'node:crypto';

import { describe, expect, it, vi } from 'vitest';

import { createPush } from '../services/push/create-push.service';
import { signJwt, type ServiceAccount } from '../services/push/service-account.service';

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});
const account: ServiceAccount = {
  client_email: 'push@famic-test.iam.gserviceaccount.com',
  project_id: 'famic-test',
  private_key: privateKey,
};
const part = (value: string) => JSON.parse(Buffer.from(value, 'base64url').toString());

describe('signJwt', () => {
  it('writes the claims Google expects and an RS256 signature that verifies', async () => {
    const [header, claims, signature] = (await signJwt(account, 1_700_000_000_000)).split('.');
    expect(part(header!)).toEqual({ alg: 'RS256', typ: 'JWT' });
    expect(part(claims!)).toEqual({
      iss: account.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: 1_700_000_000,
      exp: 1_700_003_600,
    });
    expect(signature).toMatch(/^[\w-]+$/);
    expect(
      verify(
        'RSA-SHA256',
        Buffer.from(`${header}.${claims}`),
        publicKey,
        Buffer.from(signature!, 'base64url'),
      ),
    ).toBe(true);
  });

  it('uses the account token_uri as the audience', async () => {
    const jwt = await signJwt({ ...account, token_uri: 'https://example.test/token' }, 0);
    expect(part(jwt.split('.')[1]!).aud).toBe('https://example.test/token');
  });
});

describe('access token cache', () => {
  it('mints once while valid, again after it expires, and shares one in-flight mint', async () => {
    let clock = 0;
    const oauth = vi.fn(async () => Response.json({ access_token: `t${clock}`, expires_in: 3600 }));
    const fcm = vi.fn(async () => Response.json({ name: 'ok' }));
    const fetchFn = vi.fn(async (url: string | URL | Request) =>
      String(url).includes('oauth') ? oauth() : fcm(),
    );
    const push = createPush(account, fetchFn as never, () => clock);
    const send = () => push.send({ token: 'x', data: { type: 'envelopes' } });

    await Promise.all([send(), send(), send()]);
    expect(oauth).toHaveBeenCalledTimes(1);
    clock = 3_000_000; // inside the hour, so the cached token stands
    await send();
    expect(oauth).toHaveBeenCalledTimes(1);
    clock = 3_600_000; // past expiry minus the early margin
    await send();
    expect(oauth).toHaveBeenCalledTimes(2);
  });

  it('reports a token FCM no longer knows as gone', async () => {
    const fetchFn = vi.fn(async (url: string | URL | Request) =>
      String(url).includes('oauth')
        ? Response.json({ access_token: 't', expires_in: 3600 })
        : Response.json({ error: { details: [{ errorCode: 'UNREGISTERED' }] } }, { status: 404 }),
    );
    expect(await createPush(account, fetchFn as never).send({ token: 'x' })).toBe('gone');
  });
});

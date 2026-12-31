import { generateKeyPairSync, verify } from 'node:crypto';

import { afterEach, describe, expect, it } from 'vitest';

import { setDrivers } from '../drivers';
import { envKeys } from '../drivers/keys/env-keys.driver';
import { noPublish } from '../drivers/publish/none-publish.driver';
import { call, joinFamily, registerDevice, signUp } from './api.fixture';

afterEach(() => {
  delete process.env.FAMIC_REALTIME_JWK;
  setDrivers({ publish: noPublish, keys: envKeys });
});

const decode = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString());

const ask = (token: string, ids: string[]) =>
  call('GET', `/v1/last-seen?userIds=${ids.join(',')}`, { token });

async function family() {
  const ana = await signUp('ana');
  const bob = await signUp('bob');
  const stranger = await signUp('str');
  const anaDevice = await registerDevice(ana.token);
  await registerDevice(bob.token);
  const created = await call('POST', '/families', { token: ana.token, body: { name: 'F' } });
  await joinFamily(ana.token, created.body.family.id, bob);
  return { ana, bob, stranger, anaDevice };
}

describe('realtime token, presence and last seen', () => {
  it('mints a 15-minute ES256 token for the device, signed with the realtime key', async () => {
    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    process.env.FAMIC_REALTIME_JWK = JSON.stringify({
      ...privateKey.export({ format: 'jwk' }),
      kid: 'k1',
    });
    const { ana, anaDevice } = await family();

    const { status, body } = await call('POST', '/v1/realtime/token', { token: ana.token });
    const [header, claims, signature] = (body.token as string).split('.') as [
      string,
      string,
      string,
    ];
    expect(status).toBe(200);
    expect(decode(header)).toEqual({ alg: 'ES256', typ: 'JWT', kid: 'k1' });
    expect(decode(claims)).toMatchObject({
      sub: ana.user.id,
      did: anaDevice.id,
      role: 'authenticated',
      aud: 'authenticated',
    });
    expect(decode(claims).exp * 1000).toBe(Math.floor(body.expiresAt / 1000) * 1000);
    expect(body.expiresAt - Date.now()).toBeGreaterThan(14 * 60_000);
    const ok = verify(
      'sha256',
      Buffer.from(`${header}.${claims}`),
      { key: publicKey, dsaEncoding: 'ieee-p1363' },
      Buffer.from(signature, 'base64url'),
    );
    expect(ok).toBe(true);
  });

  it('has no realtime token without a realtime key', async () => {
    const { ana } = await family();
    expect((await call('POST', '/v1/realtime/token', { token: ana.token })).status).toBe(404);
  });

  it('answers last seen for family only, and not for or to someone who hides', async () => {
    const { ana, bob, stranger } = await family();

    expect((await ask(bob.token, [ana.user.id])).body).toEqual({ [ana.user.id]: null });
    await call('POST', '/v1/presence', { token: ana.token, body: { state: 'away' } });
    const seen = (await ask(bob.token, [ana.user.id, stranger.user.id])).body;
    expect(Object.keys(seen)).toEqual([ana.user.id]);
    expect(seen[ana.user.id]).toBeGreaterThan(Date.now() - 60_000);
    expect((await ask(stranger.token, [ana.user.id])).body).toEqual({});

    await call('POST', '/v1/presence', { token: ana.token, body: { state: 'hidden' } });
    expect((await ask(bob.token, [ana.user.id])).body).toEqual({ [ana.user.id]: null });
    expect((await ask(ana.token, [bob.user.id])).body).toEqual({});
  });

  it('tells a signed-out device on its topic', async () => {
    const { ana, anaDevice } = await family();
    const sent: [string, object][] = [];
    setDrivers({ publish: { publish: (topic, message) => sent.push([topic, message]) } });
    await call('POST', '/auth/logout', { token: ana.token });
    await new Promise((r) => setTimeout(r, 50));
    expect(sent).toContainEqual([
      `d:${anaDevice.id}`,
      expect.objectContaining({ type: 'signed-out' }),
    ]);
  });
});

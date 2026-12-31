import { randomBytes } from 'node:crypto';

import { descriptorSigningInput, type CenterDescriptor } from '@famic/shared';
import { afterEach, describe, expect, it } from 'vitest';

import { centerKeyFrom } from '../drivers/keys/env-keys.driver';
import { GOOGLE_CLIENT_ID } from '../services/firebase-token.service';
import { call, joinFamily, registerDevice, signUp } from './api.fixture';
import { verifies } from './center.fixture';

afterEach(() => {
  delete process.env.FAMIC_CENTER_KEY;
});

describe('center descriptor, envelope count and deep health', () => {
  it('serves a descriptor signed with the center key', async () => {
    const seed = randomBytes(32).toString('base64url');
    process.env.FAMIC_CENTER_KEY = seed;
    const { status, body } = await call('GET', '/.well-known/famic-center');
    const descriptor = body as CenterDescriptor;

    expect(status).toBe(200);
    expect(descriptor.centerId).toBe(centerKeyFrom(seed).centerId);
    expect(descriptor.endpoints).toEqual({
      api: 'https://famic.test',
      realtime: { kind: 'ws', url: 'wss://famic.test/ws' },
    });
    expect(descriptor.capabilities).toContain('attachments');
    expect(
      verifies(descriptor.publicKey, descriptorSigningInput(descriptor), descriptor.signature),
    ).toBe(true);
  });

  it('serves the same descriptor at /famic-center (D22)', async () => {
    process.env.FAMIC_CENTER_KEY = randomBytes(32).toString('base64url');
    const wellKnown = await call('GET', '/.well-known/famic-center');
    const plain = await call('GET', '/famic-center');
    expect(plain.status).toBe(200);
    expect(plain.body).toEqual(wellKnown.body);
  });

  it('signs once per settings load, not once per request', async () => {
    process.env.FAMIC_CENTER_KEY = randomBytes(32).toString('base64url');
    const first = (await call('GET', '/.well-known/famic-center')).body as CenterDescriptor;
    await new Promise((resolve) => setTimeout(resolve, 5));
    const second = (await call('GET', '/.well-known/famic-center')).body as CenterDescriptor;
    expect(second.issuedAt).toBe(first.issuedAt);
    expect(second.signature).toBe(first.signature);
  });

  it("lists famic's Google client ID by default, an override instead, and none when off", async () => {
    process.env.FAMIC_CENTER_KEY = randomBytes(32).toString('base64url');
    const byDefault = (await call('GET', '/.well-known/famic-center')).body as CenterDescriptor;
    expect(byDefault.googleClientIds).toEqual([GOOGLE_CLIENT_ID]);

    process.env.FAMIC_CENTER_KEY = randomBytes(32).toString('base64url');
    process.env.GOOGLE_CLIENT_IDS = ',';
    const none = (await call('GET', '/.well-known/famic-center')).body as CenterDescriptor;
    expect('googleClientIds' in none).toBe(false);

    process.env.FAMIC_CENTER_KEY = randomBytes(32).toString('base64url');
    process.env.GOOGLE_CLIENT_IDS =
      'one.apps.googleusercontent.com, two.apps.googleusercontent.com';
    try {
      const listed = (await call('GET', '/.well-known/famic-center')).body as CenterDescriptor;
      expect(listed.googleClientIds).toEqual([
        'one.apps.googleusercontent.com',
        'two.apps.googleusercontent.com',
      ]);
      expect(verifies(listed.publicKey, descriptorSigningInput(listed), listed.signature)).toBe(
        true,
      );
    } finally {
      delete process.env.GOOGLE_CLIENT_IDS;
    }
  });

  it('answers 404 for a center with no key', async () => {
    expect((await call('GET', '/.well-known/famic-center')).status).toBe(404);
  });

  it('counts the messages waiting for a device', async () => {
    const ana = await signUp('ana');
    const bob = await signUp('bob');
    await registerDevice(ana.token);
    const bobDevice = await registerDevice(bob.token);
    const family = await call('POST', '/families', { token: ana.token, body: { name: 'F' } });
    await joinFamily(ana.token, family.body.family.id, bob);
    await call('POST', '/envelopes', {
      token: ana.token,
      body: { messages: [{ deviceId: bobDevice.id, ciphertext: 'x' }] },
    });
    await call('POST', '/envelopes', {
      token: ana.token,
      body: { messages: [{ deviceId: bobDevice.id, ciphertext: 'r' }], notify: false },
    });

    expect((await call('GET', '/envelopes/count', { token: bob.token })).body).toEqual({
      count: 1,
    });
    expect((await call('GET', '/envelopes/count', { token: ana.token })).body).toEqual({
      count: 0,
    });
  });

  it('touches the database only when asked to', async () => {
    expect((await call('GET', '/health')).body.database).toBeUndefined();
    expect((await call('GET', '/health?deep=1')).body).toMatchObject({ ok: true, database: true });
  });
});

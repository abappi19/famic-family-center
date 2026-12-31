import { describe, expect, it } from 'vitest';

import { call, fakeKey, registerDevice, signUp } from './api.fixture';

describe('device authorization across users', () => {
  it("never lists, deletes or edits another user's device", async () => {
    const alice = await signUp('alice');
    const bob = await signUp('bob');
    const device = await registerDevice(alice.token);
    // Bob has a device of his own: device routes refuse a session without one before anything else.
    const bobDevice = await registerDevice(bob.token);

    const bobList = await call('GET', '/devices', { token: bob.token });
    expect(bobList.body.devices.map((d: { id: string }) => d.id)).toEqual([bobDevice.id]);

    const del = await call('DELETE', `/devices/${device.id}`, { token: bob.token });
    expect(del.status).toBe(404);
    expect((await call('GET', '/me', { token: alice.token })).status).toBe(200);
    expect((await call('GET', '/devices', { token: alice.token })).body.devices).toHaveLength(1);

    const push = await call('PUT', `/devices/${device.id}/push-token`, {
      token: bob.token,
      body: { push: { gateway: 'https://push.example.dev', handle: 'stolen' } },
    });
    expect(push.status).toBe(403);
    const read = await call('GET', `/devices/${device.id}/prekeys`, { token: bob.token });
    expect(read.status).toBe(403);
  });

  it('refuses key writes from a session that has no device yet', async () => {
    const alice = await signUp('nodev');
    const device = await registerDevice(alice.token);
    const login = await call('POST', '/auth/login', {
      body: { username: alice.username, password: 'correct horse' },
    });

    const second = await call('POST', `/devices/${device.id}/prekeys`, {
      token: login.body.token,
      body: { prekeys: [{ keyId: 1, publicKey: fakeKey() }] },
    });
    expect(second.status).toBe(403);
  });

  it('logging out one session leaves the account other sessions alone', async () => {
    const alice = await signUp('multi');
    const login = await call('POST', '/auth/login', {
      body: { username: alice.username, password: 'correct horse' },
    });
    await call('POST', '/auth/logout', { token: login.body.token });

    expect((await call('GET', '/me', { token: login.body.token })).status).toBe(401);
    expect((await call('GET', '/me', { token: alice.token })).status).toBe(200);
  });

  it('rejects malformed tokens and malformed keys', async () => {
    expect((await call('GET', '/me', { token: 'not-a-token' })).status).toBe(401);

    const { token } = await signUp('bad');
    const short = await call('POST', '/devices', {
      token,
      body: {
        name: 'x',
        identityKey: 'short',
        signingKey: fakeKey(),
        signedPrekeyId: 1,
        signedPrekey: fakeKey(),
        signedPrekeySignature: fakeKey(),
      },
    });
    expect(short.status).toBe(400);
    expect((await call('GET', '/devices', { token })).body.devices).toEqual([]);
  });
});

import { eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';

import { generateSignedPrekey } from '@famic/crypto';

import { db } from '../db/client';
import { devices } from '../db/schema';
import { MAX_DEVICES } from '../services/device-registration.service';
import { call, deviceKeys, fakeKey, registerDevice, signUp } from './api.fixture';

describe('devices', () => {
  it('registers a device and attaches it to the session', async () => {
    const { token } = await signUp('dev');
    const device = await registerDevice(token);
    expect(device.pushToken).toBeUndefined();

    const me = await call('GET', '/me', { token });
    expect(me.body.device.id).toBe(device.id);

    const list = await call('GET', '/devices', { token });
    expect(list.body.devices).toHaveLength(1);
    expect(list.body.devices[0].hasPush).toBe(false);
  });

  it('uploads prekeys idempotently and only from the device itself', async () => {
    const { token } = await signUp('pre');
    const device = await registerDevice(token);
    const prekeys = [0, 1, 2].map((keyId) => ({ keyId, publicKey: fakeKey() }));

    const first = await call('POST', `/devices/${device.id}/prekeys`, { token, body: { prekeys } });
    expect(first.body.count).toBe(3);
    const retry = await call('POST', `/devices/${device.id}/prekeys`, { token, body: { prekeys } });
    expect(retry.body.count).toBe(3);
    expect((await call('GET', `/devices/${device.id}/prekeys`, { token })).body.count).toBe(3);

    const other = await signUp('other');
    const denied = await call('POST', `/devices/${device.id}/prekeys`, {
      token: other.token,
      body: { prekeys },
    });
    expect(denied.status).toBe(403);
  });

  it('sets a push token and removing the device signs its session out', async () => {
    const { token } = await signUp('push');
    const device = await registerDevice(token);
    const push = { gateway: 'https://push.example.dev', handle: 'h-1' };
    const put = await call('PUT', `/devices/${device.id}/push-token`, { token, body: { push } });
    expect(put.status).toBe(200);
    const listed = (await call('GET', '/devices', { token })).body.devices[0];
    expect(listed.hasPush).toBe(true);
    expect(listed.pushToken).toBeUndefined();

    const mode = (pushMode: string) =>
      call('PATCH', `/devices/${device.id}/push-token`, { token, body: { pushMode } });
    expect((await mode('hide')).status).toBe(200);
    expect((await mode('loud')).status).toBe(400);
    const [row] = await db
      .select({ token: devices.pushToken, mode: devices.pushMode })
      .from(devices)
      .where(eq(devices.id, device.id));
    expect(row).toEqual({ token: 'https://push.example.dev#h-1', mode: 'hide' });

    expect((await call('DELETE', `/devices/${device.id}`, { token })).status).toBe(200);
    expect((await call('GET', '/me', { token })).status).toBe(401);
  });

  it('rotates the signed prekey from the device itself, with a valid signature only', async () => {
    const { token } = await signUp('rot');
    const keys = deviceKeys();
    const device = (await call('POST', '/devices', { token, body: keys.body })).body.device;
    const next = generateSignedPrekey(keys.identity, 2);
    const body = {
      signedPrekeyId: 2,
      signedPrekey: next.keyPair.publicKey,
      signedPrekeySignature: next.signature,
    };
    expect((await call('PUT', `/devices/${device.id}/signed-prekey`, { token, body })).status).toBe(
      200,
    );
    const me = await call('GET', '/me', { token });
    expect(me.body.device).toMatchObject({ signedPrekeyId: 2, signedPrekey: body.signedPrekey });

    const forged = { ...body, signedPrekey: fakeKey() };
    expect(
      (await call('PUT', `/devices/${device.id}/signed-prekey`, { token, body: forged })).status,
    ).toBe(400);
  });

  it('refuses keys whose signatures do not verify', async () => {
    const { token } = await signUp('bad');
    const { body } = deviceKeys();
    const swapped = { ...body, identityKey: deviceKeys().body.identityKey };
    expect((await call('POST', '/devices', { token, body: swapped })).status).toBe(400);
    const badPrekey = { ...body, signedPrekey: fakeKey() };
    expect((await call('POST', '/devices', { token, body: badPrekey })).status).toBe(400);
  });

  it('replaces the old device when the same session registers again', async () => {
    const { token } = await signUp('again');
    const first = await registerDevice(token);
    const second = await registerDevice(token);
    const list = await call('GET', '/devices', { token });
    expect(list.body.devices.map((d: { id: string }) => d.id)).toEqual([second.id]);
    expect(second.id).not.toBe(first.id);
  });

  it('caps devices per user', async () => {
    const { token, user } = await signUp('many');
    const { body } = deviceKeys();
    await db
      .insert(devices)
      .values(Array.from({ length: MAX_DEVICES }, () => ({ ...body, userId: user.id })));
    expect((await call('POST', '/devices', { token, body })).status).toBe(409);
  });

  it('lets only one of two registrations at once take the last device slot', async () => {
    const { username, user } = await signUp('race');
    const { body } = deviceKeys();
    await db
      .insert(devices)
      .values(Array.from({ length: MAX_DEVICES - 1 }, () => ({ ...body, userId: user.id })));
    const login = () =>
      call('POST', '/auth/login', { body: { username, password: 'correct horse' } });
    const [a, b] = await Promise.all([login(), login()]);
    const results = await Promise.all(
      [a, b].map((s) => call('POST', '/devices', { token: s.body.token, body: deviceKeys().body })),
    );
    expect(results.map((r) => r.status).toSorted()).toEqual([200, 409]);
  });

  it('caps one-time prekeys per device', async () => {
    const { token } = await signUp('cap');
    const device = await registerDevice(token);
    const batch = (from: number) =>
      Array.from({ length: 200 }, (_, i) => ({ keyId: from + i, publicKey: fakeKey() }));
    expect(
      (await call('POST', `/devices/${device.id}/prekeys`, { token, body: { prekeys: batch(0) } }))
        .status,
    ).toBe(200);
    expect(
      (
        await call('POST', `/devices/${device.id}/prekeys`, {
          token,
          body: { prekeys: batch(200).slice(0, 1) },
        })
      ).status,
    ).toBe(400);
  });

  it('closes the live socket of a device that signs out', async () => {
    const { trackSocket } = await import('../services/delivery.service');
    const { token } = await signUp('sock');
    const device = await registerDevice(token);
    const socket = { close: vi.fn() };
    trackSocket(device.id, socket);

    await call('POST', '/auth/logout', { token });
    expect(socket.close).toHaveBeenCalledWith(4401, 'Signed out');
  });
});

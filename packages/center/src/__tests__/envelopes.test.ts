import { verifyBundle } from '@famic/crypto';
import { describe, expect, it, vi } from 'vitest';

import { DEFAULT_RETENTION_DAYS } from '../consts/retention.const';
import { setDrivers } from '../drivers';
import { noPublish } from '../drivers/publish/none-publish.driver';
import { push } from '../services/push.service';

import { call, fakeKey, joinFamily, registerDevice, signUp } from './api.fixture';

/** Two people in one family, each with a registered device, plus a stranger. */
async function setup() {
  const ana = await signUp('ana');
  const bob = await signUp('bob');
  const stranger = await signUp('str');
  const anaDevice = await registerDevice(ana.token);
  const bobDevice = await registerDevice(bob.token);
  const strangerDevice = await registerDevice(stranger.token);

  const family = await call('POST', '/families', { token: ana.token, body: { name: 'F' } });
  await joinFamily(ana.token, family.body.family.id, bob);

  return {
    ana,
    bob,
    stranger,
    anaDevice,
    bobDevice,
    strangerDevice,
    familyId: family.body.family.id,
  };
}

describe('bundles', () => {
  it('hands each one-time prekey out once, then falls back to the signed prekey', async () => {
    const { ana, bob, bobDevice } = await setup();
    await call('POST', `/devices/${bobDevice.id}/prekeys`, {
      token: bob.token,
      body: { prekeys: [{ keyId: 1, publicKey: fakeKey() }] },
    });

    const first = await call('GET', `/users/${bob.user.id}/bundles`, { token: ana.token });
    expect(first.body.bundles).toHaveLength(1);
    expect(first.body.bundles[0].oneTimePrekey.keyId).toBe(1);

    const second = await call('GET', `/users/${bob.user.id}/bundles`, { token: ana.token });
    expect(second.body.bundles[0].oneTimePrekey).toBeNull();
    expect(second.body.bundles[0].signedPrekey).toBe(bobDevice.signedPrekey);
  });

  it('tells the device to refill at 5 prekeys left and again at 0', async () => {
    const { ana, bob, bobDevice } = await setup();
    await call('POST', `/devices/${bobDevice.id}/prekeys`, {
      token: bob.token,
      body: { prekeys: [1, 2, 3, 4, 5, 6, 7, 8].map((keyId) => ({ keyId, publicKey: fakeKey() })) },
    });
    const sent: [string, object][] = [];
    setDrivers({ publish: { publish: (topic, message) => sent.push([topic, message]) } });
    const take = () => call('GET', `/users/${bob.user.id}/bundles`, { token: ana.token });
    const lows = () => sent.filter(([, m]) => (m as { type: string }).type === 'prekeys-low');

    await take();
    await take();
    expect(lows()).toHaveLength(0);
    await take();
    expect(lows()).toHaveLength(1);
    expect(lows()[0]![0]).toBe(`d:${bobDevice.id}`);
    for (let i = 0; i < 4; i++) await take();
    expect(lows()).toHaveLength(1);
    await take();
    expect(lows()).toHaveLength(2);
    await take();
    expect(lows()).toHaveLength(2);
    setDrivers({ publish: noPublish });
  });

  it('serves a bundle with valid signatures', async () => {
    const { ana, bob } = await setup();
    const fetched = await call('GET', `/users/${bob.user.id}/bundles`, { token: ana.token });
    const bundle = fetched.body.bundles[0];
    expect(verifyBundle(bundle)).toBe(true);
  });

  it('refuses bundles to someone outside the family', async () => {
    const { bob, stranger } = await setup();
    expect(
      (await call('GET', `/users/${bob.user.id}/bundles`, { token: stranger.token })).status,
    ).toBe(404);
  });

  it('lists member devices for the family', async () => {
    const { ana, familyId } = await setup();
    const devices = await call('GET', `/families/${familyId}/devices`, { token: ana.token });
    expect(devices.body.devices).toHaveLength(2);
    expect(devices.body.devices[0].identityKeySignature).toBeTypeOf('string');
  });
});

describe('envelopes', () => {
  it('delivers to a family device and deletes on acknowledge', async () => {
    const { ana, bob, bobDevice, anaDevice } = await setup();
    const sent = await call('POST', '/envelopes', {
      token: ana.token,
      body: { messages: [{ deviceId: bobDevice.id, ciphertext: 'opaque' }] },
    });
    expect(sent.status).toBe(200);

    const pulled = await call('GET', '/envelopes', { token: bob.token });
    expect(pulled.body.envelopes).toEqual([
      expect.objectContaining({
        ciphertext: 'opaque',
        senderUserId: ana.user.id,
        senderDeviceId: anaDevice.id,
      }),
    ]);

    const ack = await call('POST', '/envelopes/ack', {
      token: bob.token,
      body: { ids: [pulled.body.envelopes[0].id] },
    });
    expect(ack.body.deleted).toBe(1);
    expect((await call('GET', '/envelopes', { token: bob.token })).body.envelopes).toHaveLength(0);
  });

  it('acks and answers the next page in one pull, and acks inside a send', async () => {
    const { ana, bob, anaDevice, bobDevice } = await setup();
    const send = (token: string, deviceId: string, ciphertext: string, ack?: string[]) =>
      call('POST', '/envelopes', {
        token,
        body: { messages: [{ deviceId, ciphertext }], ...(ack ? { ack } : {}) },
      });
    await send(ana.token, bobDevice.id, 'one');

    const first = await call('POST', '/envelopes/pull', { token: bob.token, body: {} });
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ hasMore: false, dropped: 0 });
    expect(first.body.envelopes.map((e: { ciphertext: string }) => e.ciphertext)).toEqual(['one']);

    await send(ana.token, bobDevice.id, 'two');
    const second = await call('POST', '/envelopes/pull', {
      token: bob.token,
      body: { ack: [first.body.envelopes[0].id] },
    });
    expect(second.body.envelopes.map((e: { ciphertext: string }) => e.ciphertext)).toEqual(['two']);

    // Bob's delivered receipt carries the ack for 'two'.
    const receipt = await send(bob.token, anaDevice.id, 'delivered', [second.body.envelopes[0].id]);
    expect(receipt.status).toBe(200);
    expect((await call('GET', '/envelopes', { token: bob.token })).body.envelopes).toHaveLength(0);
  });

  it('hands push the notify flag and the hint, and refuses an oversized hint', async () => {
    const { ana, bobDevice } = await setup();
    const notify = vi.spyOn(push, 'notify');
    const send = (extra: object) =>
      call('POST', '/envelopes', {
        token: ana.token,
        body: { messages: [{ deviceId: bobDevice.id, ciphertext: 'x' }], ...extra },
      });

    expect((await send({ notify: false, hint: 'receipt' })).status).toBe(200);
    await send({});
    await send({ hint: 'photo', family: true });
    expect(notify.mock.calls.map(([, batch]) => batch)).toEqual([
      { senderUserId: ana.user.id, notify: false, hint: 'receipt', family: undefined },
      { senderUserId: ana.user.id, notify: true, hint: undefined, family: undefined },
      { senderUserId: ana.user.id, notify: true, hint: 'photo', family: true },
    ]);
    expect((await send({ hint: 'x'.repeat(33) })).status).toBe(400);
    notify.mockRestore();
  });

  it('keeps other devices’ copies when one device acknowledges', async () => {
    const { ana, bob, bobDevice } = await setup();
    const login = await call('POST', '/auth/login', {
      body: { username: bob.username, password: 'correct horse' },
    });
    const tablet = await registerDevice(login.body.token);

    await call('POST', '/envelopes', {
      token: ana.token,
      body: {
        messages: [
          { deviceId: bobDevice.id, ciphertext: 'for phone' },
          { deviceId: tablet.id, ciphertext: 'for tablet' },
        ],
      },
    });

    const phone = await call('GET', '/envelopes', { token: bob.token });
    await call('POST', '/envelopes/ack', {
      token: bob.token,
      body: { ids: phone.body.envelopes.map((e: any) => e.id) },
    });

    const onTablet = await call('GET', '/envelopes', { token: login.body.token });
    expect(onTablet.body.envelopes.map((e: any) => e.ciphertext)).toEqual(['for tablet']);
  });

  it('refuses a device outside the family and acks from another device', async () => {
    const { ana, bob, bobDevice, strangerDevice, stranger } = await setup();
    const denied = await call('POST', '/envelopes', {
      token: ana.token,
      body: { messages: [{ deviceId: strangerDevice.id, ciphertext: 'x' }] },
    });
    expect(denied.status).toBe(403);

    await call('POST', '/envelopes', {
      token: ana.token,
      body: { messages: [{ deviceId: bobDevice.id, ciphertext: 'x' }] },
    });
    const pulled = await call('GET', '/envelopes', { token: bob.token });
    const stolen = await call('POST', '/envelopes/ack', {
      token: stranger.token,
      body: { ids: [pulled.body.envelopes[0].id] },
    });
    expect(stolen.body.deleted).toBe(0);
  });

  it('needs a registered device to send or receive', async () => {
    const fresh = await signUp('new');
    expect((await call('GET', '/envelopes', { token: fresh.token })).status).toBe(409);
  });
});

describe('client version gate', () => {
  it('answers 426 to a client older than the minimum', async () => {
    process.env.MIN_CLIENT_VERSION = '1.2.0';
    const { app } = await import('./app.fixture');
    const old = await app.handle(
      new Request('http://famic.test/health', { headers: { 'x-famic-version': '1.1.9' } }),
    );
    const current = await app.handle(
      new Request('http://famic.test/health', { headers: { 'x-famic-version': '1.10.0' } }),
    );
    delete process.env.MIN_CLIENT_VERSION;
    expect(old.status).toBe(426);
    expect(current.status).toBe(200);
  });
});

describe('retention', () => {
  it('purges envelopes older than seven days and keeps newer ones', async () => {
    const { ana, bob, bobDevice } = await setup();
    await call('POST', '/envelopes', {
      token: ana.token,
      body: { messages: [{ deviceId: bobDevice.id, ciphertext: 'x' }] },
    });

    const { purgeExpiredEnvelopes, ENVELOPE_TTL_MS } =
      await import('../services/retention.service');
    expect(await purgeExpiredEnvelopes()).toBe(0);
    expect(await purgeExpiredEnvelopes(Date.now() + ENVELOPE_TTL_MS + 1000)).toBeGreaterThan(0);
    expect((await call('GET', '/envelopes', { token: bob.token })).body.envelopes).toHaveLength(0);
  });
});

describe('waiting cap', () => {
  async function filled() {
    const ctx = await setup();
    const { db } = await import('../db/client');
    const { envelopes } = await import('../db/schema');
    /** `n` rows waiting for Bob from `from`, older than anything sent next. */
    const fill = async (
      from: 'ana' | 'bob',
      n: number,
      ciphertext = 'old',
      ageMs = 1000,
      notify = true,
    ) => {
      const sender = from === 'ana' ? ctx.ana : ctx.bob;
      const device = from === 'ana' ? ctx.anaDevice : ctx.bobDevice;
      for (let i = 0; i < n; i += 1000)
        await db.insert(envelopes).values(
          Array.from({ length: Math.min(1000, n - i) }, () => ({
            recipientDeviceId: ctx.bobDevice.id,
            senderUserId: sender.user.id,
            senderDeviceId: device.id,
            ciphertext,
            notify,
            createdAt: new Date(Date.now() - ageMs),
          })),
        );
    };
    const send = async () => {
      await call('POST', '/envelopes', {
        token: ctx.ana.token,
        body: { messages: [{ deviceId: ctx.bobDevice.id, ciphertext: 'new' }] },
      });
      // The cap is enforced after the response, so the sender doesn't wait for it.
      await new Promise((r) => setTimeout(r, 200));
    };
    const pull = () => call('GET', '/envelopes', { token: ctx.bob.token });
    return { ...ctx, fill, send, pull };
  }
  const has = (body: { envelopes: { ciphertext: string }[] }, text: string) =>
    body.envelopes.some((e) => e.ciphertext === text);

  it('drops the oldest past the cap and says how many once', async () => {
    const { MAX_WAITING } = await import('../services/envelope.service');
    const { fill, send, pull } = await filled();
    await fill('bob', 1, 'oldest', 60_000);
    await fill('bob', MAX_WAITING - 1);
    await send();

    const first = await pull();
    expect(first.body.dropped).toBe(1);
    expect(has(first.body as never, 'oldest')).toBe(false);
    expect((await pull()).body.dropped).toBe(0);
  });

  it('drops a sender’s own oldest past their share, not anyone else’s', async () => {
    const { MAX_WAITING_PER_SENDER } = await import('../services/envelope.service');
    const { fill, send, pull } = await filled();
    await fill('bob', 1, 'keep', 120_000);
    await fill('ana', 1, 'ana-oldest', 60_000);
    await fill('ana', MAX_WAITING_PER_SENDER - 1);
    await send();

    const first = await pull();
    expect(first.body.dropped).toBe(1);
    expect(has(first.body as never, 'keep')).toBe(true);
    expect(has(first.body as never, 'ana-oldest')).toBe(false);
  });

  it('drops receipts and other control messages before messages, and does not report them', async () => {
    const { MAX_WAITING } = await import('../services/envelope.service');
    const { fill, send, pull } = await filled();
    await fill('bob', 1, 'oldest-text', 60_000);
    await fill('bob', 1, 'receipt', 1000, false);
    await fill('bob', MAX_WAITING - 2);
    await send();

    const first = await pull();
    expect(first.body.dropped).toBe(0);
    expect(has(first.body as never, 'oldest-text')).toBe(true);
    expect(has(first.body as never, 'receipt')).toBe(false);
  });

  it('counts the cap at most once a minute per device', async () => {
    const { CAP_CHECK_MS, MAX_WAITING } = await import('../services/envelope.service');
    const { fill, send, pull } = await filled();
    await send();
    await fill('bob', MAX_WAITING);
    await send();
    expect((await pull()).body.dropped).toBe(0);

    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now + CAP_CHECK_MS);
    await send();
    clock.mockRestore();
    expect((await pull()).body.dropped).toBe(3);
  });

  it('refuses a batch that names one device twice', async () => {
    const { ana, bobDevice } = await setup();
    const twice = { deviceId: bobDevice.id, ciphertext: 'x' };
    const sent = await call('POST', '/envelopes', {
      token: ana.token,
      body: { messages: [twice, twice] },
    });
    expect(sent.status).toBe(400);
  });

  it('keeps envelopes for the retention days the owner set', async () => {
    const { ana, bobDevice } = await setup();
    const send = () =>
      call('POST', '/envelopes', {
        token: ana.token,
        body: { messages: [{ deviceId: bobDevice.id, ciphertext: 'x' }] },
      });
    const { purgeExpiredEnvelopes } = await import('../services/retention.service');
    const { updateSettings } = await import('../services/center-settings.service');
    const threeDays = Date.now() + 3 * 24 * 60 * 60 * 1000;
    try {
      await send();
      await updateSettings({ retentionDays: 10 });
      expect(await purgeExpiredEnvelopes(threeDays)).toBe(0);
      await updateSettings({ retentionDays: 2 });
      expect(await purgeExpiredEnvelopes(threeDays)).toBeGreaterThan(0);
    } finally {
      await updateSettings({ retentionDays: DEFAULT_RETENTION_DAYS });
    }
  });
});

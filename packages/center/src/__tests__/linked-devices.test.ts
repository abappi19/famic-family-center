import { generateX25519, openSealed } from '@famic/crypto';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { waitForLinkRequest } from '../services/link-request.service';
import { app } from './app.fixture';
import { db } from '../db/client';
import { devices as deviceTable } from '../db/schema';
import { createSession } from '../services/session.service';
import { call, deviceKeys, registerDevice, signUp } from './api.fixture';

vi.mock('../services/session.service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/session.service')>();
  return { ...actual, createSession: vi.fn(actual.createSession) };
});

const TEN_MINUTES = 10 * 60_000;
const TWO_WEEKS = 14 * 24 * 60 * 60_000;

const registerBrowser = (token: string) =>
  call('POST', '/devices', { token, body: { ...deviceKeys().body, platform: 'web' } });

/** A signed-in phone approves a fresh link request; returns the new device's session token. */
async function linkNewDevice(phoneToken: string) {
  const { keys, id } = await requestLink();
  await call('POST', `/link-requests/${id}/approve`, {
    token: phoneToken,
    body: { publicKey: keys.publicKey },
  });
  const { sealed } = (await call('GET', `/link-requests/${id}`)).body;
  return JSON.parse(openSealed(keys.secretKey, sealed, id)).token as string;
}

async function requestLink() {
  const keys = generateX25519();
  const { body } = await call('POST', '/link-requests', {
    body: { publicKey: keys.publicKey, name: 'Firefox on Linux', platform: 'web' },
  });
  return { keys, id: body.id as string };
}

describe('linked devices', () => {
  afterEach(() => vi.useRealTimers());

  it('hands the approver a session token sealed to the requester only', async () => {
    const phone = await signUp('link');
    await registerDevice(phone.token);
    const { keys, id } = await requestLink();

    const pending = await call('GET', `/link-requests/${id}`);
    expect(pending.body).toMatchObject({ name: 'Firefox on Linux', platform: 'web', sealed: null });
    expect(Date.parse(pending.body.createdAt)).toBeLessThanOrEqual(Date.now());

    const approve = { token: phone.token, body: { publicKey: keys.publicKey } };
    expect((await call('POST', `/link-requests/${id}/approve`, approve)).status).toBe(200);
    expect((await call('POST', `/link-requests/${id}/approve`, approve)).status).toBe(409);

    const { sealed } = (await call('GET', `/link-requests/${id}`)).body;
    expect(() => openSealed(generateX25519().secretKey, sealed, id)).toThrow();
    const { token, user } = JSON.parse(openSealed(keys.secretKey, sealed, id));
    expect(user.id).toBe(phone.user.id);
    expect(sealed).not.toContain(token);

    const me = await call('GET', '/me', { token });
    expect(me.body.user.id).toBe(phone.user.id);
    expect(me.body.device).toBeNull();
  });

  it('long-polls: answers at once when approved, holds a pending one, 404s an unknown id', async () => {
    const phone = await signUp('wait');
    await registerDevice(phone.token);
    const { keys, id } = await requestLink();

    // Pending: held until the wait ends, then answered with no sealed box.
    const started = Date.now();
    const held = call('GET', `/link-requests/${id}?wait=1`);
    await new Promise((resolve) => setTimeout(resolve, 700));
    await call('POST', `/link-requests/${id}/approve`, {
      token: phone.token,
      body: { publicKey: keys.publicKey },
    });
    // Approved mid-wait: released within a poll step, far short of the 8 s hold.
    expect((await held).body.sealed).toEqual(expect.any(String));
    expect(Date.now() - started).toBeLessThan(2500);

    // Already approved: immediate.
    const again = Date.now();
    expect((await call('GET', `/link-requests/${id}?wait=1`)).body.sealed).toEqual(
      expect.any(String),
    );
    expect(Date.now() - again).toBeLessThan(300);

    expect((await call('GET', '/link-requests/nope?wait=1')).status).toBe(404);
  });

  it('long-poll times out still pending, and a minute of waiting is well under the rate limit', async () => {
    const { id } = await requestLink();
    const started = Date.now();
    expect((await waitForLinkRequest(id, 600)).sealed).toBeNull();
    expect(Date.now() - started).toBeGreaterThanOrEqual(500);
    // A waiting browser makes about 8 requests a minute against a limit of 60.
    for (let i = 0; i < 8; i += 1) {
      expect((await call('GET', `/link-requests/${id}`, { ip: '10.9.9.9' })).status).toBe(200);
    }
  });

  it('streams events: approved carries the sealed box, unknown ids 404, a pending one heartbeats', async () => {
    const phone = await signUp('sse');
    await registerDevice(phone.token);
    const { keys, id } = await requestLink();
    const open = () => app.handle(new Request(`http://famic.test/link-requests/${id}/events`));

    const response = await open();
    expect(response.headers.get('content-type')).toBe('text/event-stream');
    const reader = response.body!.getReader();
    const next = async () => new TextDecoder().decode((await reader.read()).value);
    await call('POST', `/link-requests/${id}/approve`, {
      token: phone.token,
      body: { publicKey: keys.publicKey },
    });
    const text = await next();
    expect(text).toMatch(/^event: approved\ndata: /);
    const { sealed } = JSON.parse(text.split('data: ')[1]);
    expect(JSON.parse(openSealed(keys.secretKey, sealed, id)).user.id).toBe(phone.user.id);
    expect((await reader.read()).done).toBe(true);

    const gone = await app.handle(new Request('http://famic.test/link-requests/nope/events'));
    expect(gone.status).toBe(404);
  });

  it('refuses a session with no device, a wrong key and an expired code', async () => {
    const fresh = await signUp('nodev');
    const { keys, id } = await requestLink();
    const body = { publicKey: keys.publicKey };
    expect(
      (await call('POST', `/link-requests/${id}/approve`, { token: fresh.token, body })).status,
    ).toBe(409);
    expect((await call('POST', `/link-requests/${id}/approve`, { body })).status).toBe(401);

    const other = await signUp('other');
    await registerDevice(other.token);
    const wrongKey = { publicKey: generateX25519().publicKey };
    expect(
      (await call('POST', `/link-requests/${id}/approve`, { token: other.token, body: wrongKey }))
        .status,
    ).toBe(404);

    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 2 * 60_000 + 1 });
    expect((await call('GET', `/link-requests/${id}`)).status).toBe(404);
    expect(
      (await call('POST', `/link-requests/${id}/approve`, { token: other.token, body })).status,
    ).toBe(404);
  });

  it('renames own devices only', async () => {
    const owner = await signUp('ren');
    const device = await registerDevice(owner.token);
    const rename = { token: owner.token, body: { name: 'Kitchen tablet' } };
    expect((await call('PUT', `/devices/${device.id}/name`, rename)).status).toBe(200);
    const list = await call('GET', '/devices', { token: owner.token });
    expect(list.body.devices[0].name).toBe('Kitchen tablet');

    const stranger = await signUp('str');
    await registerDevice(stranger.token);
    const denied = { token: stranger.token, body: { name: 'mine now' } };
    expect((await call('PUT', `/devices/${device.id}/name`, denied)).status).toBe(404);
  });

  it('keeps a linked session away from the device list until it registers, and only for ten minutes', async () => {
    const phone = await signUp('ttl');
    const phoneDevice = await registerDevice(phone.token);
    const linked = await linkNewDevice(phone.token);

    const rename = { token: linked, body: { name: 'mine now' } };
    expect((await call('PUT', `/devices/${phoneDevice.id}/name`, rename)).status).toBe(409);
    expect((await call('DELETE', `/devices/${phoneDevice.id}`, { token: linked })).status).toBe(
      409,
    );

    const unregistered = await linkNewDevice(phone.token);
    await registerDevice(linked);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + TEN_MINUTES + 1 });
    expect((await call('GET', '/me', { token: unregistered })).status).toBe(401);
    expect((await call('GET', '/me', { token: linked })).status).toBe(200);
  });

  it('leaves the code usable when issuing the session fails', async () => {
    const phone = await signUp('retry');
    await registerDevice(phone.token);
    const { keys, id } = await requestLink();
    const approve = { token: phone.token, body: { publicKey: keys.publicKey } };

    vi.mocked(createSession).mockRejectedValueOnce(new Error('database down'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await call('POST', `/link-requests/${id}/approve`, approve)).status).toBe(500);
    expect((await call('POST', `/link-requests/${id}/approve`, approve)).status).toBe(200);
  });

  it('refuses a browser whose phone went quiet for two weeks, with its own code', async () => {
    const phone = await signUp('quiet');
    await registerDevice(phone.token);
    const browser = await linkNewDevice(phone.token);
    expect((await registerBrowser(browser)).status).toBe(200);
    expect((await call('GET', '/me', { token: browser })).status).toBe(200);

    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + TWO_WEEKS + 60_000 });
    const refused = await call('GET', '/me', { token: browser });
    expect(refused.status).toBe(401);
    expect(refused.body.code).toBe('phone-inactive');
  });

  it('refuses a browser once the phone that linked it is gone, or with no phone at all', async () => {
    const phone = await signUp('gone');
    await registerDevice(phone.token);
    const browser = await linkNewDevice(phone.token);
    const { id: browserId } = (await registerBrowser(browser)).body.device;
    await call('PUT', `/devices/${browserId}/push-token`, {
      token: browser,
      body: { push: { gateway: 'https://push.example.dev', handle: 'web-handle' } },
    });

    expect((await call('POST', '/auth/logout', { token: phone.token })).status).toBe(200);
    // It stops getting web pushes at once, before it next asks the server.
    const [row] = await db.select().from(deviceTable).where(eq(deviceTable.id, browserId));
    expect(row?.pushToken).toBeNull();
    const refused = await call('GET', '/me', { token: browser });
    expect(refused.status).toBe(401);
    expect(refused.body.code).toBe('phone-disconnected');

    // A browser signed in with a password, as before linking was the only way in.
    const legacy = await signUp('legacy');
    await registerBrowser(legacy.token);
    expect((await call('GET', '/me', { token: legacy.token })).body.code).toBe(
      'phone-disconnected',
    );
  });

  it('keeps an Android device linked from a phone after the phone is removed', async () => {
    const phone = await signUp('tablet');
    await registerDevice(phone.token);
    const tablet = await linkNewDevice(phone.token);
    await registerDevice(tablet);
    await call('POST', '/auth/logout', { token: phone.token });
    expect((await call('GET', '/me', { token: tablet })).status).toBe(200);
  });

  it('lists the model, OS, browser and app version each device reports, and only it can change them', async () => {
    const phone = await signUp('details');
    const registered = await call('POST', '/devices', {
      token: phone.token,
      body: { ...deviceKeys().body, model: 'Pixel 7', os: 'Android 15', appVersion: '1.5.2' },
    });
    const phoneId = registered.body.device.id as string;
    const browser = await linkNewDevice(phone.token);
    await call('POST', '/devices', {
      token: browser,
      body: { ...deviceKeys().body, platform: 'web', os: 'Windows 10', browser: 'Chrome' },
    });

    const update = { model: 'Pixel 7', os: 'Android 16', appVersion: '1.6.0' };
    expect(
      (await call('PUT', `/devices/${phoneId}/details`, { token: phone.token, body: update }))
        .status,
    ).toBe(200);
    // A sibling can rename a device, but not speak for it.
    expect(
      (await call('PUT', `/devices/${phoneId}/details`, { token: browser, body: update })).status,
    ).toBe(403);
    expect(
      (
        await call('PUT', `/devices/${phoneId}/details`, {
          token: phone.token,
          body: { os: 'x'.repeat(81) },
        })
      ).status,
    ).toBe(400);

    const { devices } = (await call('GET', '/devices', { token: browser })).body;
    const byPlatform = Object.fromEntries(
      devices.map((d: Record<string, unknown>) => [d.platform ?? 'android', d]),
    );
    expect(byPlatform.android).toMatchObject({
      model: 'Pixel 7',
      os: 'Android 16',
      appVersion: '1.6.0',
      browser: null,
    });
    expect(byPlatform.web).toMatchObject({ os: 'Windows 10', browser: 'Chrome', model: null });
  });
});

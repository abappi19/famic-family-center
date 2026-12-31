import { eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { db } from '../db/client';
import { devices } from '../db/schema';
import { wakePush } from '../drivers/push/wake-push.driver';
import type { PushBatch } from '../services/push.service';
import { gatewayOf } from '../services/push/push-target.util';
import { call, registerDevice, signUp } from './api.fixture';

const GATEWAY = 'https://push.example.dev';
type Mode = 'off' | 'hide' | 'show';

const stored = async (id: string) =>
  (await db.select({ token: devices.pushToken }).from(devices).where(eq(devices.id, id)))[0]!.token;

async function deviceWith(
  pushToken: string | null,
  pushMode: Mode = 'show',
  platform: 'android' | 'web' = 'android',
) {
  const { token, user } = await signUp('wake');
  const device = await registerDevice(token);
  await db.update(devices).set({ pushToken, pushMode, platform }).where(eq(devices.id, device.id));
  return { id: device.id as string, userId: user.id as string, token };
}

let sender: string;
const batch = (extra: Partial<PushBatch> = {}): PushBatch => ({
  senderUserId: sender,
  notify: true,
  ...extra,
});

beforeAll(async () => {
  sender = (await signUp('alice')).user.id as string;
});

function gateway(
  answer: () => Response | Promise<Response> = () => new Response(null, { status: 202 }),
) {
  const fetchFn = vi.fn(async (_url: string, _init?: RequestInit) => answer());
  const wait = vi.fn(async () => {});
  return { fetchFn, wait, push: wakePush(fetchFn as unknown as typeof fetch, wait) };
}

/** The handles a batch woke, for one device in this mode. */
async function woken(mode: Mode, extra: Partial<PushBatch> = {}, platform?: 'android' | 'web') {
  const { fetchFn, push } = gateway();
  const { id } = await deviceWith(`${GATEWAY}#h-${mode}`, mode, platform);
  await push.notify([id], batch(extra));
  return fetchFn.mock.calls.map(([, init]) => JSON.parse(init!.body as string).handle);
}

describe('wake push', () => {
  it('posts only the handle to the gateway the device registered', async () => {
    const { fetchFn, push } = gateway();
    const { id } = await deviceWith(`${GATEWAY}/v1#handle-1`);
    await push.notify([id], batch({ hint: 'photo' }));
    expect(fetchFn).toHaveBeenCalledOnce();
    const [url, init] = fetchFn.mock.calls[0]!;
    expect(url).toBe(`${GATEWAY}/v1/wake`);
    expect(init!.body).toBe('{"handle":"handle-1"}');
  });

  it('drops the registration when the gateway says the token is gone', async () => {
    const { push } = gateway(() => new Response(null, { status: 410 }));
    const { id } = await deviceWith(`${GATEWAY}#dead`);
    await push.notify([id], batch());
    expect(await stored(id)).toBeNull();
  });

  it('retries once after a fault, and never after a refusal', async () => {
    const failing = gateway(() => new Response(null, { status: 503 }));
    const { id } = await deviceWith(`${GATEWAY}#h`);
    await failing.push.notify([id], batch());
    expect(failing.fetchFn).toHaveBeenCalledTimes(2);
    expect(failing.wait).toHaveBeenCalledOnce();

    const offline = gateway(() => Promise.reject(new Error('offline')));
    await offline.push.notify([id], batch());
    expect(offline.fetchFn).toHaveBeenCalledTimes(2);

    for (const status of [400, 429]) {
      const refused = gateway(() => new Response(null, { status }));
      await refused.push.notify([id], batch());
      expect(refused.fetchFn).toHaveBeenCalledOnce();
    }
    expect(await stored(id)).toBe(`${GATEWAY}#h`);
  });

  it('sends nothing for a raw FCM token from before the gateway', async () => {
    const { fetchFn, push } = gateway();
    const { id } = await deviceWith('fcm-raw-token:APA91b');
    await push.notify([id], batch());
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('follows each push mode, and wakes every mode for a `wake` batch', async () => {
    expect(await woken('off')).toEqual([]);
    expect(await woken('show', { hint: 'photo' })).toEqual(['h-show']);
    expect(await woken('show', { notify: false, hint: 'reaction' })).toEqual([]);
    expect(await woken('hide', { notify: false, hint: 'reaction' })).toEqual(['h-hide']);
    for (const hint of ['receipt', 'edit', 'delete'])
      expect(await woken('hide', { notify: false, hint })).toEqual([]);
    expect(await woken('hide', { notify: false })).toEqual([]);
    for (const mode of ['off', 'hide', 'show'] as const)
      expect(await woken(mode, { notify: false, wake: true })).toEqual([`h-${mode}`]);
  });

  it('wakes a browser for messages but never for a phone-only wake or its own sends', async () => {
    expect(await woken('show', {}, 'web')).toEqual(['h-show']);
    expect(await woken('show', { notify: false, wake: true }, 'web')).toEqual([]);
    const { fetchFn, push } = gateway();
    const own = await deviceWith(`${GATEWAY}#own`, 'show', 'web');
    await push.notify([own.id], { senderUserId: own.userId, notify: true });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("wakes the sender's own phone in hide mode, so it syncs what it sent", async () => {
    const { fetchFn, push } = gateway();
    const own = await deviceWith(`${GATEWAY}#own`, 'hide');
    await push.notify([own.id], { senderUserId: own.userId, notify: true });
    expect(fetchFn).toHaveBeenCalledOnce();
  });

  it('wakes each user of a family notice unless they turned pushes off', async () => {
    const { fetchFn, push } = gateway();
    const on = await deviceWith(`${GATEWAY}#on`, 'hide');
    const off = await deviceWith(`${GATEWAY}#off`, 'off');
    await push.notice([on.userId, off.userId], {
      title: 'Home',
      body: 'x',
      tag: 't',
      familyId: 'f',
    });
    expect(fetchFn.mock.calls.map(([, init]) => init!.body)).toEqual(['{"handle":"on"}']);
  });
});

describe('push registration', () => {
  it("stores the gateway and handle, and takes an old app's FCM token without storing it", async () => {
    const { id, token } = await deviceWith(null);
    const put = (body: object) => call('PUT', `/devices/${id}/push-token`, { token, body });
    expect((await put({ push: { gateway: `${GATEWAY}/`, handle: 'h_1-x' } })).status).toBe(200);
    expect(await stored(id)).toBe(`${GATEWAY}#h_1-x`);
    expect((await put({ pushToken: 'fcm-old', pushMode: 'show' })).status).toBe(200);
    expect(await stored(id)).toBeNull();
    expect((await put({ push: { gateway: GATEWAY, handle: 'not#base64' } })).status).toBe(400);
  });

  it('refuses gateways the center must not call', () => {
    expect(gatewayOf('https://push.famic.axonpack.dev')).toBe('https://push.famic.axonpack.dev');
    for (const bad of [
      'http://push.example.dev',
      'https://localhost',
      'https://127.0.0.1',
      'https://[::1]',
      'https://push.example.dev:8443',
      'https://user:pw@push.example.dev',
      'https://intranet',
      'not a url',
    ])
      expect(gatewayOf(bad)).toBeNull();
  });
});

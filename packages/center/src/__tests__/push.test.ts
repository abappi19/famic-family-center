import { generateKeyPairSync } from 'node:crypto';

import { eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { db } from '../db/client';
import { devices } from '../db/schema';
import {
  createPush,
  loadServiceAccount,
  noticeMessage,
  type PushBatch,
  type ServiceAccount,
  webPushMessage,
} from '../services/push.service';
import { registerDevice, signUp } from './api.fixture';

const account: ServiceAccount = {
  client_email: 'push@famic-test.iam.gserviceaccount.com',
  project_id: 'famic-test',
  private_key: generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  }).privateKey,
};

const json = (body: unknown, status = 200) => Response.json(body, { status });

async function deviceWithToken(
  pushToken: string,
  pushMode: 'off' | 'hide' | 'show' = 'show',
  platform: 'android' | 'web' = 'android',
) {
  const { token } = await signUp('push');
  const device = await registerDevice(token);
  await db.update(devices).set({ pushToken, pushMode, platform }).where(eq(devices.id, device.id));
  return device.id as string;
}

let sender: { id: string; fullName: string };
const batch = (extra: Partial<PushBatch> = {}): PushBatch => ({
  senderUserId: sender.id,
  notify: true,
  ...extra,
});

beforeAll(async () => {
  sender = (await signUp('alice')).user as typeof sender;
});

/** A fetch that answers the OAuth call with a token and every FCM call with `fcm`. */
function fakeFetch(fcm: () => Response) {
  return vi.fn(
    async (
      url: string | URL | Request,
      _init?: { headers?: Record<string, string>; body?: unknown },
    ) => (String(url).includes('oauth') ? json({ access_token: 'tok', expires_in: 3600 }) : fcm()),
  );
}

describe('loadServiceAccount', () => {
  const valid = JSON.stringify(account);

  it('is off with nothing, an empty file or whitespace', () => {
    expect(loadServiceAccount({})).toBeNull();
    expect(loadServiceAccount({ FIREBASE_SERVICE_ACCOUNT_FILE: '/x' }, () => '')).toBeNull();
    expect(loadServiceAccount({ FIREBASE_SERVICE_ACCOUNT: '  \n' })).toBeNull();
  });

  it('reads the file first and falls back to the string', () => {
    expect(
      loadServiceAccount({ FIREBASE_SERVICE_ACCOUNT_FILE: '/x' }, () => valid)?.project_id,
    ).toBe('famic-test');
    const fromString = loadServiceAccount(
      { FIREBASE_SERVICE_ACCOUNT_FILE: '/x', FIREBASE_SERVICE_ACCOUNT: valid },
      () => {
        throw new Error('missing');
      },
    );
    expect(fromString?.client_email).toBe(account.client_email);
  });

  it('says what is wrong without echoing the content', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(
      loadServiceAccount({ FIREBASE_SERVICE_ACCOUNT: '{"private_key":"SECRET-KEY' }),
    ).toBeNull();
    expect(error).toHaveBeenCalledOnce();
    expect(String(error.mock.calls[0])).not.toContain('SECRET');
    error.mockRestore();
  });
});

describe('push', () => {
  it('does nothing when unconfigured', async () => {
    const fetchFn = vi.fn();
    const off = createPush(null, fetchFn as never);
    await off.notify([await deviceWithToken('t-off')], batch());
    expect(off.enabled).toBe(false);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('sends a data-only high-priority message and reuses the access token', async () => {
    const fetchFn = fakeFetch(() => json({ name: 'ok' }));
    const push = createPush(account, fetchFn as never);
    const a = await deviceWithToken('t-a');
    const b = await deviceWithToken('t-b');
    await push.notify([a], batch());
    await push.notify([b, a], batch());

    const calls = fetchFn.mock.calls.map(([url]) => String(url));
    expect(calls.filter((u) => u.includes('oauth'))).toHaveLength(1);
    const sends = fetchFn.mock.calls.filter(([url]) => String(url).includes('fcm'));
    expect(sends).toHaveLength(3);
    const first = sends[0] as [string, { headers: Record<string, string>; body: string }];
    expect(first[0]).toContain('/projects/famic-test/messages:send');
    expect(first[1].headers.authorization).toBe('Bearer tok');
    const { message } = JSON.parse(first[1].body);
    expect(message).toEqual({
      token: 't-a',
      data: {
        type: 'envelopes',
        push: 'hidden',
        title: 'Family center',
        message: 'New message',
        tag: 'new-message',
        channelId: 'chat',
      },
      android: { priority: 'HIGH', collapse_key: 'envelopes' },
    });
    expect(JSON.stringify(message)).not.toMatch(/ciphertext|conversation|sender/i);
  });

  it('signs the OAuth assertion with the service account', async () => {
    const fetchFn = fakeFetch(() => json({}));
    await createPush(account, fetchFn as never).notify([await deviceWithToken('t-jwt')], batch());
    const oauth = fetchFn.mock.calls.find(([url]) => String(url).includes('oauth')) as [
      string,
      { body: URLSearchParams },
    ];
    const [header, claims, signature] = (oauth[1].body.get('assertion') as string).split('.');
    expect(JSON.parse(Buffer.from(header!, 'base64url').toString())).toEqual({
      alg: 'RS256',
      typ: 'JWT',
    });
    expect(JSON.parse(Buffer.from(claims!, 'base64url').toString())).toMatchObject({
      iss: account.client_email,
      scope: expect.stringContaining('firebase.messaging'),
    });
    expect(signature).toBeTruthy();
  });

  it('clears a token FCM no longer knows', async () => {
    const fetchFn = fakeFetch(() =>
      json({ error: { details: [{ errorCode: 'UNREGISTERED' }] } }, 404),
    );
    const id = await deviceWithToken('t-gone');
    await createPush(account, fetchFn as never).notify([id], batch());
    const [row] = await db
      .select({ token: devices.pushToken })
      .from(devices)
      .where(eq(devices.id, id));
    expect(row?.token).toBeNull();
  });

  it('keeps the token on a server error and never throws', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchFn = fakeFetch(() => json({}, 500));
    const id = await deviceWithToken('t-keep');
    await expect(
      createPush(account, fetchFn as never).notify([id], batch()),
    ).resolves.toBeUndefined();
    const [row] = await db
      .select({ token: devices.pushToken })
      .from(devices)
      .where(eq(devices.id, id));
    expect(row?.token).toBe('t-keep');
    warn.mockRestore();
  });

  it('logs one line per push with a short device id, kind and outcome, never the token', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const ok = await deviceWithToken('t-secret-ok');
    const gone = await deviceWithToken('t-secret-gone');
    const fetchFn = vi.fn(async (url: string | URL | Request, init?: { body?: unknown }) => {
      if (String(url).includes('oauth')) return json({ access_token: 'tok', expires_in: 3600 });
      return String(init?.body).includes('t-secret-gone') ? json({}, 404) : json({});
    });
    await createPush(account, fetchFn as never).notify([ok, gone], batch({ wake: true }));
    const lines = info.mock.calls.map((call) => String(call[0]));
    expect(lines).toContain(`Push: ${ok.slice(0, 8)} silent wake sent`);
    expect(lines).toContain(`Push: ${gone.slice(0, 8)} silent wake FCM 404, token wiped`);
    expect(lines.join('\n')).not.toContain('t-secret');
    info.mockRestore();
  });
});

async function sent(
  pushMode: 'off' | 'hide' | 'show',
  extra: Partial<PushBatch> = {},
  platform: 'android' | 'web' = 'android',
) {
  const fetchFn = fakeFetch(() => json({ name: 'ok' }));
  const id = await deviceWithToken(`t-${pushMode}-${Math.random()}`, pushMode, platform);
  await createPush(account, fetchFn as never).notify([id], batch(extra));
  return fetchFn.mock.calls
    .filter(([url]) => String(url).includes('fcm'))
    .map(([, init]) => JSON.parse(String(init?.body)).message);
}

describe('push modes', () => {
  it('sends nothing to a device that turned pushes off', async () => {
    expect(await sent('off')).toEqual([]);
    expect(await sent('off', { hint: 'photo' })).toEqual([]);
  });

  it('keeps show data only, and quiet for notify: false', async () => {
    const [message] = await sent('show', { hint: 'photo' });
    expect(message.notification).toBeUndefined();
    expect(message.data).toMatchObject({ type: 'envelopes', message: 'New message' });
    // The phone's own fallback says less than hide mode: no name, no kind of message.
    expect(JSON.stringify(message)).not.toContain(sender.fullName);
    expect(await sent('show', { notify: false, hint: 'reaction' })).toEqual([]);
  });

  it('writes a visible, content-free notice per hint in hide mode', async () => {
    const [photo] = await sent('hide', { hint: 'photo' });
    expect(photo.notification).toEqual({
      title: sender.fullName,
      body: `${sender.fullName} sent a photo`,
    });
    expect(photo.data).toEqual({ type: 'envelopes', push: 'hidden' });
    expect(photo.android.notification.tag).toBe(`${sender.id}:direct`);
    expect(photo.android.collapse_key).toBe(`${sender.id}:direct`);

    const [family] = await sent('hide', { hint: 'location', family: true });
    expect(family.notification.title).toBe(`${sender.fullName} (Family)`);
    expect(family.notification.body).toBe(`${sender.fullName} shared a location`);
    expect(family.android.notification.tag).toBe(`${sender.id}:family`);

    // A reaction goes without a data push, but hide mode still says so.
    const [reaction] = await sent('hide', { notify: false, hint: 'reaction' });
    expect(reaction.notification.body).toBe(`${sender.fullName} reacted`);
  });

  it('skips receipts, edits and deletes in hide mode', async () => {
    for (const hint of ['receipt', 'edit', 'delete'])
      expect(await sent('hide', { notify: false, hint })).toEqual([]);
    // An old client's receipt: no hint, notify off.
    expect(await sent('hide', { notify: false })).toEqual([]);
  });

  it('reads a missing or unknown hint as a plain message', async () => {
    for (const hint of [undefined, 'hologram']) {
      const [message] = await sent('hide', { hint });
      expect(message.notification.body).toBe(`${sender.fullName} sent you a message`);
    }
    expect(await sent('hide', { notify: false, hint: 'hologram' })).toEqual([]);
  });

  it('wakes a device for a sharing request in every mode, silently', async () => {
    // A request can only be answered if the phone wakes, so the data push goes even with
    // notifications off or hidden, and it never shows anything by itself.
    for (const mode of ['off', 'hide', 'show'] as const) {
      const [message] = await sent(mode, { notify: false, wake: true });
      expect(message.notification).toBeUndefined();
      expect(message.data).toEqual({ type: 'envelopes' });
      expect(message.android.priority).toBe('HIGH');
    }
  });
});

it("gives the sender's own devices the data push, not a notice about themselves", async () => {
  const { token, user } = await signUp('self');
  const device = await registerDevice(token);
  await db
    .update(devices)
    .set({ pushToken: 't-self', pushMode: 'hide' })
    .where(eq(devices.id, device.id));
  const fetchFn = fakeFetch(() => json({ name: 'ok' }));
  await createPush(account, fetchFn as never).notify([device.id], {
    senderUserId: user.id,
    notify: true,
    hint: 'photo',
  });
  const [, init] = fetchFn.mock.calls.find(([url]) => String(url).includes('fcm'))!;
  expect(JSON.parse(String(init?.body)).message.data).toMatchObject({
    type: 'envelopes',
    message: 'New message',
  });
});

describe('family notices', () => {
  const notice = { title: 'Home', body: 'Cat asked to join the family', tag: 't', familyId: 'f' };

  it('shows the same name-only notice in show and hide mode, and nothing when off', () => {
    expect(noticeMessage('tok', 'off', notice)).toBeNull();
    const show = noticeMessage('tok', 'show', notice);
    expect(show).toEqual(noticeMessage('tok', 'hide', notice));
    expect(show).toMatchObject({
      notification: { title: 'Home', body: 'Cat asked to join the family' },
      data: { type: 'family', familyId: 'f' },
      android: { notification: { channel_id: 'family', tag: 't' } },
    });
  });

  it('sends to the device of each user', async () => {
    const fetchFn = fakeFetch(() => json({ name: 'ok' }));
    const users = [];
    for (const pushToken of ['n-1', 'n-2']) {
      const { token, user } = await signUp('notice');
      const device = await registerDevice(token);
      await db.update(devices).set({ pushToken }).where(eq(devices.id, device.id));
      users.push(user.id as string);
    }
    await createPush(account, fetchFn as never).notice(users, notice);
    const tokens = fetchFn.mock.calls
      .filter(([url]) => String(url).includes('fcm'))
      .map(([, init]) => JSON.parse(String(init?.body)).message.token);
    expect(tokens.sort()).toEqual(['n-1', 'n-2']);
  });
});

describe('web push', () => {
  it('shows the generic notice in show mode, with the data the open tab syncs from', async () => {
    const [message] = await sent('show', { hint: 'photo' }, 'web');
    expect(message.android).toBeUndefined();
    expect(message.notification).toBeUndefined();
    expect(message.data).toMatchObject({ type: 'envelopes' });
    expect(message.webpush).toEqual({
      headers: { TTL: '86400', Urgency: 'high' },
      notification: { title: 'Family center', body: 'New message', tag: 'new-message' },
      fcm_options: { link: 'https://famic.axonpack.dev/' },
    });
    expect(JSON.stringify(message)).not.toContain(sender.fullName);
  });

  it('writes the name-only notice in hide mode and links the direct chat', async () => {
    const [message] = await sent('hide', { hint: 'photo' }, 'web');
    expect(message.notification).toBeUndefined();
    expect(message.webpush.notification).toEqual({
      title: sender.fullName,
      body: `${sender.fullName} sent a photo`,
      tag: `${sender.id}:direct`,
    });
    expect(message.webpush.fcm_options.link).toMatch(
      /^https:\/\/famic\.axonpack\.dev\/chat\/direct%3A/,
    );
    const [family] = await sent('hide', { family: true }, 'web');
    expect(family.webpush.fcm_options.link).toBe('https://famic.axonpack.dev/');
  });

  it('sends nothing when off, and never the phone-only sharing wake push', async () => {
    expect(await sent('off', {}, 'web')).toEqual([]);
    for (const mode of ['off', 'hide', 'show'] as const)
      expect(await sent(mode, { notify: false, wake: true }, 'web')).toEqual([]);
  });

  it('opens the family tab for a family notice', () => {
    const notice = { title: 'Home', body: 'Cat joined', tag: 't', familyId: 'f' };
    expect(webPushMessage(noticeMessage('tok', 'show', notice), '/family')).toEqual({
      token: 'tok',
      data: { type: 'family', familyId: 'f' },
      webpush: {
        headers: { TTL: '86400', Urgency: 'high' },
        notification: { title: 'Home', body: 'Cat joined', tag: 't' },
        fcm_options: { link: 'https://famic.axonpack.dev/family' },
      },
    });
  });
});

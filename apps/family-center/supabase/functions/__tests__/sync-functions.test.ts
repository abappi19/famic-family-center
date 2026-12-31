import { beforeEach, describe, expect, it, vi } from 'vitest';

import { setDrivers } from '@famic/center/drivers/index';
import { memoryKv } from '@famic/center/drivers/kv/memory-kv.driver';
import { status } from '@famic/center/utils/http-error.util';

import { createHandler, type Route } from '../_shared/handler';

vi.mock('@famic/center/db/client', () => ({ db: {}, sql: null }));
vi.mock('@famic/center/services/center-settings.service', () => ({
  loadSettings: async () => ({}),
  isAllowedOrigin: () => false,
}));
const authenticate = vi.fn();
vi.mock('@famic/center/services/session.service', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  authenticate: (token?: string) => authenticate(token),
}));

// Each function's index.ts calls `serve(routes)`; capture the routes instead of starting Deno.
const served: Record<string, Route[]> = {};
let current = '';
vi.mock('../_shared/runtime', () => ({
  endpoints: {},
  serve: (routes: Route[]) => (served[current] = routes),
  waitUntil: (work: Promise<unknown>) => void work,
}));

const services = vi.hoisted(() => ({
  pendingEnvelopes: vi.fn(),
  storeEnvelopes: vi.fn(),
  acknowledgeEnvelopes: vi.fn(),
  pendingCount: vi.fn(),
  takeDropped: vi.fn(() => 0),
  refusedHint: vi.fn(),
  storeAttachment: vi.fn(),
  fetchAttachment: vi.fn(),
  ackAttachment: vi.fn(),
  mintRealtimeToken: vi.fn(),
  notePresenceState: vi.fn(),
  lastSeenOf: vi.fn(),
  runRetention: vi.fn(),
}));
vi.mock('@famic/center/services/envelope.service', async (original) => ({
  ...(await original<object>()),
  pendingEnvelopes: services.pendingEnvelopes,
  storeEnvelopes: services.storeEnvelopes,
  acknowledgeEnvelopes: services.acknowledgeEnvelopes,
  pendingCount: services.pendingCount,
  takeDropped: services.takeDropped,
}));
vi.mock('@famic/center/services/media-rules.service', () => ({
  refusedHint: services.refusedHint,
}));
vi.mock('@famic/center/services/attachment.service', () => ({
  storeAttachment: services.storeAttachment,
  fetchAttachment: services.fetchAttachment,
  ackAttachment: services.ackAttachment,
  // The cap itself is tested in the center; here the bytes only pass through.
  readUpload: async (request: Request) => new Uint8Array(await request.arrayBuffer()),
}));
vi.mock('@famic/center/services/realtime-token.service', () => ({
  mintRealtimeToken: services.mintRealtimeToken,
}));
vi.mock('@famic/center/services/presence.service', () => ({
  notePresenceState: services.notePresenceState,
  lastSeenOf: services.lastSeenOf,
}));
vi.mock('@famic/center/services/retention.service', () => ({
  runRetention: services.runRetention,
}));

setDrivers({ kv: memoryKv });

for (const name of ['envelopes', 'attachments', 'v1', 'internal']) {
  current = name;
  served[name] = (await import(`../${name}/routes.ts`)).routes;
}
const handlers = Object.fromEntries(
  Object.entries(served).map(([name, routes]) => [name, createHandler(routes)]),
);

const DEVICE = '0b6c2a52-4d1e-4c35-9a53-3b0f8b1d2e7f';
const OTHER = '7d1f0a52-4d1e-4c35-9a53-3b0f8b1d2e70';
const signedIn = { user: { id: 'u1', username: 'ann' }, sessionId: 's1', deviceId: DEVICE };

let ip = 0;
const call = (
  fn: string,
  method: string,
  path: string,
  init: {
    json?: unknown;
    body?: RequestInit['body'];
    token?: string;
    headers?: Record<string, string>;
  } = {},
) =>
  handlers[fn]!(
    new Request(`http://edge.test${path}`, {
      method,
      headers: {
        'cf-connecting-ip': `10.1.0.${ip++}`,
        ...(init.json === undefined ? {} : { 'content-type': 'application/json' }),
        ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
        ...init.headers,
      },
      body: init.json === undefined ? init.body : JSON.stringify(init.json),
      redirect: 'manual',
    }),
  );

beforeEach(() => {
  process.env.TRUST_PROXY = 'cloudflare';
  authenticate.mockReset();
  authenticate.mockImplementation(async (token?: string) => {
    if (token !== 'good') throw status(401, { error: 'Sign in again' });
    return signedIn;
  });
  for (const fn of Object.values(services)) fn.mockReset();
  services.takeDropped.mockReturnValue(0);
});

const strip = (p: string) => (p.length > 1 ? p.replace(/\/$/, '') : p);
const routeStrings = (name: string) => served[name]!.map((r) => `${r.method} ${r.path}`).sort();

describe('route strings match the Elysia routes and tables', () => {
  it('has every Elysia route under these paths, with the same string', async () => {
    const { createApp } = await import('@famic/center/app');
    const app = createApp({
      endpoints: {
        api: 'https://famic.test',
        realtime: { kind: 'ws', url: 'wss://famic.test/ws' },
      },
      drivers: {},
      streams: true,
    });
    const elysia = (prefix: string) =>
      app.routes
        .filter((r) => r.path === prefix || r.path.startsWith(`${prefix}/`))
        .map((r) => `${r.method} ${strip(r.path)}`)
        .sort();
    for (const name of ['envelopes', 'attachments', 'v1', 'internal'])
      expect(routeStrings(name)).toEqual(elysia(`/${name}`));
  });

  it('covers every rate budget that names one of these routes', async () => {
    const { ROUTE_BUDGETS } = await import('@famic/center/services/rate-budget.const');
    const mine = new Set(Object.keys(served).flatMap(routeStrings));
    const budgeted = Object.keys(ROUTE_BUDGETS).filter((k) =>
      /^\w+ \/(envelopes|attachments|v1|internal)(\/|$)/.test(k),
    );
    expect(budgeted.length).toBeGreaterThan(0);
    for (const key of budgeted) expect(mine).toContain(key);
  });

  it('has no ETag routes among them', async () => {
    const { ETAG_ROUTES } = await import('@famic/center/utils/etag.util');
    for (const name of Object.keys(served))
      for (const r of served[name]!) expect(ETAG_ROUTES.has(r.path)).toBe(false);
  });
});

describe('auth is required', () => {
  const cases: [string, string, string][] = [
    ['envelopes', 'GET', '/envelopes'],
    ['envelopes', 'POST', '/envelopes'],
    ['envelopes', 'POST', '/envelopes/ack'],
    ['envelopes', 'POST', '/envelopes/pull'],
    ['envelopes', 'GET', '/envelopes/count'],
    ['attachments', 'POST', `/attachments?to=${DEVICE}`],
    ['attachments', 'GET', `/attachments/${DEVICE}`],
    ['attachments', 'POST', `/attachments/${DEVICE}/ack`],
    ['v1', 'POST', '/v1/realtime/token'],
    ['v1', 'POST', '/v1/presence'],
    ['v1', 'GET', `/v1/last-seen?userIds=${DEVICE}`],
  ];
  it.each(cases)('%s %s %s gives 401 without a token', async (fn, method, path) => {
    const res = await call(fn, method, path);
    expect(res.status).toBe(401);
  });
});

describe('envelopes', () => {
  it('pulls the waiting messages', async () => {
    services.pendingEnvelopes.mockResolvedValue([{ id: 'e1' }]);
    const res = await call('envelopes', 'GET', '/envelopes', { token: 'good' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ envelopes: [{ id: 'e1' }], hasMore: false, dropped: 0 });
    expect(services.pendingEnvelopes).toHaveBeenCalledWith(DEVICE);
  });

  it('sends, counts and acknowledges', async () => {
    services.storeEnvelopes.mockResolvedValue([{ id: 'e2' }]);
    const send = await call('envelopes', 'POST', '/envelopes', {
      token: 'good',
      json: { messages: [{ deviceId: OTHER, ciphertext: 'abc' }] },
    });
    expect(await send.json()).toEqual({ envelopes: [{ id: 'e2' }] });
    services.pendingCount.mockResolvedValue(3);
    const count = await call('envelopes', 'GET', '/envelopes/count', { token: 'good' });
    expect(await count.json()).toEqual({ count: 3 });
    services.acknowledgeEnvelopes.mockResolvedValue(1);
    const ack = await call('envelopes', 'POST', '/envelopes/ack', {
      token: 'good',
      json: { ids: [OTHER] },
    });
    expect(await ack.json()).toEqual({ deleted: 1 });
  });

  it('answers 200 with the refusal when family rules refuse the hint', async () => {
    services.refusedHint.mockResolvedValue({ kind: 'photo' });
    const res = await call('envelopes', 'POST', '/envelopes', {
      token: 'good',
      json: { messages: [{ deviceId: OTHER, ciphertext: 'abc' }], hint: 'photo' },
    });
    expect(await res.json()).toEqual({ envelopes: [], refused: { kind: 'photo' } });
    expect(services.storeEnvelopes).not.toHaveBeenCalled();
  });

  it('gives 400 for a bad body and 409 for a session with no device', async () => {
    const bad = await call('envelopes', 'POST', '/envelopes/ack', {
      token: 'good',
      json: { ids: ['nope'] },
    });
    expect(bad.status).toBe(400);
    authenticate.mockResolvedValue({ ...signedIn, deviceId: null });
    const none = await call('envelopes', 'GET', '/envelopes/count', { token: 'good' });
    expect(none.status).toBe(409);
    expect(await none.json()).toEqual({ error: 'Register this device first' });
  });
});

describe('attachments', () => {
  it('uploads raw bytes', async () => {
    services.storeAttachment.mockResolvedValue({ id: 'a1' });
    const res = await call('attachments', 'POST', `/attachments?to=${DEVICE},${OTHER}`, {
      token: 'good',
      body: new Uint8Array([1, 2, 3]),
      headers: { 'content-type': 'application/octet-stream' },
    });
    expect(await res.json()).toEqual({ attachment: { id: 'a1' } });
    const [user, to, bytes] = services.storeAttachment.mock.calls[0]!;
    expect([user, to, [...bytes]]).toEqual(['u1', [DEVICE, OTHER], [1, 2, 3]]);
  });

  it('answers a download with 302 to the signed link, or the bytes', async () => {
    services.fetchAttachment.mockResolvedValueOnce({ url: 'https://files.test/x?sig=1' });
    const redirect = await call('attachments', 'GET', `/attachments/${DEVICE}`, { token: 'good' });
    expect(redirect.status).toBe(302);
    expect(redirect.headers.get('location')).toBe('https://files.test/x?sig=1');
    expect(redirect.headers.get('cache-control')).toBe('no-store');
    expect(redirect.headers.get('x-frame-options')).toBe('DENY');
    services.fetchAttachment.mockResolvedValueOnce({ bytes: new Uint8Array([9, 8]) });
    const direct = await call('attachments', 'GET', `/attachments/${DEVICE}`, { token: 'good' });
    expect(direct.headers.get('content-type')).toBe('application/octet-stream');
    expect([...new Uint8Array(await direct.arrayBuffer())]).toEqual([9, 8]);
  });

  it('acknowledges, and refuses a bad id with 400 and a missing file with 404', async () => {
    const ok = await call('attachments', 'POST', `/attachments/${DEVICE}/ack`, { token: 'good' });
    expect(await ok.json()).toEqual({ ok: true });
    const bad = await call('attachments', 'GET', '/attachments/abc', { token: 'good' });
    expect(bad.status).toBe(400);
    services.fetchAttachment.mockRejectedValue(status(404, { error: 'No such file' }));
    const gone = await call('attachments', 'GET', `/attachments/${DEVICE}`, { token: 'good' });
    expect(gone.status).toBe(404);
  });
});

describe('v1', () => {
  it('mints a token for the device', async () => {
    services.mintRealtimeToken.mockReturnValue({ token: 't' });
    const res = await call('v1', 'POST', '/v1/realtime/token', { token: 'good' });
    expect(await res.json()).toEqual({ token: 't' });
    expect(services.mintRealtimeToken).toHaveBeenCalledWith('u1', DEVICE);
  });

  it('notes presence and reads last seen', async () => {
    const res = await call('v1', 'POST', '/v1/presence', {
      token: 'good',
      json: { state: 'away' },
    });
    expect(await res.json()).toEqual({ ok: true });
    expect(services.notePresenceState).toHaveBeenCalledWith('u1', { state: 'away' });
    const bad = await call('v1', 'POST', '/v1/presence', { token: 'good', json: { state: 'x' } });
    expect(bad.status).toBe(400);
    services.lastSeenOf.mockResolvedValue({ a: 1 });
    const seen = await call('v1', 'GET', `/v1/last-seen?userIds=${DEVICE},${OTHER}`, {
      token: 'good',
    });
    expect(await seen.json()).toEqual({ a: 1 });
    expect(services.lastSeenOf).toHaveBeenCalledWith('u1', [DEVICE, OTHER]);
  });

  it('gives 400 for last-seen without userIds', async () => {
    const res = await call('v1', 'GET', '/v1/last-seen', { token: 'good' });
    expect(res.status).toBe(400);
  });
});

describe('internal', () => {
  it('looks like a missing endpoint without the secret, or with a wrong one', async () => {
    delete process.env.FAMIC_CRON_SECRET;
    const unset = await call('internal', 'POST', '/internal/retention');
    expect(unset.status).toBe(404);
    process.env.FAMIC_CRON_SECRET = 'cron';
    const wrong = await call('internal', 'POST', '/internal/retention', { token: 'nope' });
    expect(wrong.status).toBe(404);
    expect(await wrong.json()).toEqual({ error: 'No such endpoint' });
    expect(services.runRetention).not.toHaveBeenCalled();
  });

  it('runs the retention pass with the secret', async () => {
    process.env.FAMIC_CRON_SECRET = 'cron';
    services.runRetention.mockResolvedValue({ ok: true, envelopes: 2, attachments: 1 });
    const res = await call('internal', 'POST', '/internal/retention', { token: 'cron' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, envelopes: 2, attachments: 1 });
  });
});

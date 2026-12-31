import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { db } from '../db/client';

import { postgresKv } from '../drivers/kv/postgres-kv.driver';
import { BUDGETS } from '../services/rate-budget.const';
import { checkRouteBudgets, clientIp, recordFailure } from '../services/rate-limit.service';
import { call } from './api.fixture';

const hit = (key: string, now: number, by: 0 | 1 = 1, windowMs = 1000) =>
  postgresKv.hit([{ key, windowMs, by }], now);

describe('postgres limiter', () => {
  it('counts a batch in one statement, each key in its own window, answering in order', async () => {
    const counts = await postgresKv.hit(
      [
        { key: 'b:1', windowMs: 1000, by: 1 },
        { key: 'a:1', windowMs: 5000, by: 1 },
      ],
      0,
    );
    expect(counts).toEqual([
      { count: 1, resetAt: 1000 },
      { count: 1, resetAt: 5000 },
    ]);
    // `by: 0` reads without spending.
    expect(await hit('a:1', 100, 0)).toEqual([{ count: 1, resetAt: 5000 }]);
  });

  it('keeps its counters in an unlogged table', async () => {
    const result = (await db.execute(
      sql`select relpersistence from pg_class where relname = 'rate_limits'`,
    )) as unknown as { rows: { relpersistence: string }[] };
    expect(result.rows[0]?.relpersistence).toBe('u');
  });

  it('loses no hit when many land at once', async () => {
    const counts = await Promise.all(Array.from({ length: 50 }, () => hit('race', 0)));
    expect(counts.map(([c]) => c!.count).sort((a, b) => a - b)).toEqual(
      Array.from({ length: 50 }, (_, i) => i + 1),
    );
  });
});

const from = (n: number) => ({ ip: `10.67.${n >> 8}.${n & 255}` });

describe('lockouts', () => {
  it('locks a username out after its failures, with retry-after, even with the right password', async () => {
    await call('POST', '/auth/signup', {
      body: { username: 'guessed', fullName: 'G', password: 'correct horse' },
    });
    const { limit } = BUDGETS['login-fail-user'];
    for (let i = 0; i < limit; i++) {
      // A new address each time: the lock follows the account, not the guesser.
      const wrong = await call('POST', '/auth/login', {
        body: { username: 'Guessed', password: `wrong ${i}` },
      });
      expect(wrong.status).toBe(401);
    }
    const locked = await call('POST', '/auth/login', {
      body: { username: 'guessed', password: 'correct horse' },
    });
    expect(locked.status).toBe(429);
    expect(locked.body.retryAfter).toBeGreaterThan(60);
  });

  it('locks an address out of invite guessing', async () => {
    const ip = '10.66.0.1';
    for (let i = 0; i < BUDGETS['invite-miss-ip'].limit; i++)
      expect((await call('GET', `/invites/NOPE${i}AAAAA`, { ip })).status).toBe(404);
    expect((await call('GET', '/invites/NOPEXAAAAA', { ip })).status).toBe(429);
    expect((await call('GET', '/invites/NOPEXAAAAA', { ip: '10.66.0.2' })).status).toBe(404);
  });

  it('locks the whole center once many addresses miss, so a botnet gains nothing', async () => {
    const { limit, windowMs } = BUDGETS['invite-miss-center'];
    // Past the windows the other tests opened on the real clock.
    const at = Date.now() + 10 * windowMs;
    for (let n = 0; n < limit; n++) await recordFailure('GET', '/invites/:code', from(n), at);
    await expect(checkRouteBudgets('GET', '/invites/:code', from(9999), at)).rejects.toMatchObject({
      status: 429,
    });
    // The window ends and guessing may start again.
    await expect(
      checkRouteBudgets('GET', '/invites/:code', from(9999), at + windowMs),
    ).resolves.toBeUndefined();
  });
});

describe('normal traffic', () => {
  it('a busy device stays under every budget for a minute', async () => {
    const who = { ip: '10.68.0.1', userId: 'busy-user', deviceId: 'busy-device' };
    const minute = async (route: string, times: number, method = 'POST') => {
      for (let i = 0; i < times; i++) await checkRouteBudgets(method, route, who, 0);
    };
    // A day's backlog: 200 queued sends plus receipts, acks debounced to 250 ms, a sync (three
    // directory reads, prekeys, the inbox) after every send, 20 photos up and down, link previews.
    await minute('/envelopes', 200);
    await minute('/envelopes/ack', 240);
    await minute('/families', 200, 'GET');
    await minute('/families/:id', 200, 'GET');
    await minute('/envelopes', 200, 'GET');
    await minute('/attachments', 20);
    await minute('/attachments/:id', 20, 'GET');
    await minute('/attachments/:id/ack', 20);
    await minute('/link-preview', 20, 'GET');
    await minute('/v1/last-seen', 4, 'GET');
  });
});

const request = (headers: Record<string, string>) => ({
  request: new Request('http://x', { headers }),
  server: { requestIP: () => ({ address: '172.18.0.5' }) },
});

describe('client address', () => {
  it('reads the entry its proxies vouch for and never the one a caller sends', () => {
    const spoofed = {
      'x-forwarded-for': '6.6.6.6, 1.2.3.4, 172.18.0.9',
      'cf-connecting-ip': '7.7.7.7',
    };
    const read = (mode?: string) => {
      if (mode) process.env.TRUST_PROXY = mode;
      else delete process.env.TRUST_PROXY;
      return clientIp(request(spoofed));
    };
    try {
      expect(read()).toBe('172.18.0.5');
      expect(read('xff')).toBe('172.18.0.9');
      expect(read('xff:2')).toBe('1.2.3.4');
      expect(read('cloudflare')).toBe('7.7.7.7');
      process.env.TRUST_PROXY = 'xff:3';
      expect(clientIp(request({ 'x-forwarded-for': '1.2.3.4' }))).toBe('172.18.0.5');
    } finally {
      process.env.TRUST_PROXY = 'cloudflare';
    }
  });
});

import { describe, expect, it, vi } from 'vitest';

import { call, signUp } from './api.fixture';

describe('auth', () => {
  it('signs up, reads me, and never returns the password hash', async () => {
    const { token, user } = await signUp('ana');
    expect(user.passwordHash).toBeUndefined();

    const me = await call('GET', '/me', { token });
    expect(me.status).toBe(200);
    expect(me.body.user.id).toBe(user.id);
    expect(me.body.device).toBeNull();
  });

  it('refuses a taken username, case-insensitively', async () => {
    const { username } = await signUp('bob');
    const again = await call('POST', '/auth/signup', {
      body: { username: username.toUpperCase(), fullName: 'B', password: 'correct horse' },
    });
    expect(again.status).toBe(409);
  });

  it('logs in with the right password only, with one error for both failures', async () => {
    const { username } = await signUp('cat');
    const good = await call('POST', '/auth/login', {
      body: { username, password: 'correct horse' },
    });
    expect(good.status).toBe(200);
    expect(good.body.token).toBeTypeOf('string');

    const wrong = await call('POST', '/auth/login', { body: { username, password: 'nope nope' } });
    const missing = await call('POST', '/auth/login', {
      body: { username: 'nobody', password: 'x' },
    });
    expect(wrong.status).toBe(401);
    expect(missing.body).toEqual(wrong.body);
  });

  it('rejects a missing or revoked token', async () => {
    expect((await call('GET', '/me')).status).toBe(401);

    const { token } = await signUp('dan');
    await call('POST', '/auth/logout', { token });
    expect((await call('GET', '/me', { token })).status).toBe(401);
  });

  it('validates the body', async () => {
    const bad = await call('POST', '/auth/signup', {
      body: { username: 'a', fullName: '', password: 'x' },
    });
    expect(bad.status).toBe(400);
  });

  it('refuses an empty profile update', async () => {
    const { token } = await signUp('empty');
    expect((await call('PATCH', '/me', { token, body: {} })).status).toBe(400);
  });

  it('updates the profile', async () => {
    const { token } = await signUp('eve');
    const updated = await call('PATCH', '/me', { token, body: { fullName: 'Eve Q', avatar: 3 } });
    expect(updated.body.user).toMatchObject({ fullName: 'Eve Q', avatar: 3 });
  });
});

describe('client address', () => {
  it('ignores forwarded headers unless the proxy is trusted', async () => {
    const { clientIp } = await import('../services/rate-limit.service');
    const request = new Request('http://famic.test/');
    const server = { requestIP: () => ({ address: '203.0.113.7' }) };
    const headers = { 'x-forwarded-for': '1.2.3.4', 'cf-connecting-ip': '5.6.7.8' };

    delete process.env.TRUST_PROXY;
    expect(clientIp({ request, headers, server })).toBe('203.0.113.7');
    process.env.TRUST_PROXY = 'cloudflare';
    expect(clientIp({ request, headers, server })).toBe('5.6.7.8');
    expect(clientIp({ request, headers: { 'x-forwarded-for': '1.2.3.4' }, server })).toBe(
      '203.0.113.7',
    );
  });

  it('keeps counting signups when a spoofed address changes on every request', async () => {
    delete process.env.TRUST_PROXY;
    const statuses = [];
    for (let i = 0; i < 6; i += 1) {
      const response = await call('POST', '/auth/signup', {
        ip: `198.51.100.${i}`,
        body: { username: `spoof${i}x`, fullName: 'S', password: 'correct horse' },
      });
      statuses.push(response.status);
    }
    process.env.TRUST_PROXY = 'cloudflare';
    expect(statuses.at(-1)).toBe(429);
  });
});

describe('login rate limit', () => {
  it('locks a username out after ten attempts in a minute', async () => {
    const { username } = await signUp('rate');
    let last = 0;
    for (let i = 0; i < 11; i += 1) {
      last = (
        await call('POST', '/auth/login', {
          ip: `10.9.9.${i}`,
          body: { username, password: 'wrong wrong' },
        })
      ).status;
    }
    expect(last).toBe(429);
  });
});

describe('password hashes', () => {
  it('hashes with p = 2 and still verifies a hash made with p = 1', async () => {
    const { scryptSync } = await import('node:crypto');
    const { hashPassword, verifyPassword } = await vi.importActual<
      typeof import('../services/password.service')
    >('../services/password.service');
    expect((await hashPassword('pw')).split('$').slice(1, 4)).toEqual(['65536', '8', '2']);

    const salt = Buffer.from('0123456789abcdef');
    const key = scryptSync('pw', salt, 32, { N: 2 ** 16, r: 8, p: 1, maxmem: 128 * 1024 * 1024 });
    const older = ['scrypt', 65536, 8, 1, salt.toString('base64'), key.toString('base64')].join(
      '$',
    );
    expect(await verifyPassword('pw', older)).toBe(true);
    expect(await verifyPassword('nope', older)).toBe(false);
  });
});

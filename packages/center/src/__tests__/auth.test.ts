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

  it('refuses username and password sign-up and login with the google-only code', async () => {
    for (const path of ['/auth/signup', '/auth/login']) {
      const res = await call('POST', path, {
        body: { username: 'ana', password: 'correct horse' },
      });
      expect(res.status).toBe(403);
      expect(res.body).toEqual({
        error: 'Sign in with Google to join this family',
        code: 'google-only',
      });
    }
  });

  it('rejects a missing or revoked token', async () => {
    expect((await call('GET', '/me')).status).toBe(401);

    const { token } = await signUp('dan');
    await call('POST', '/auth/logout', { token });
    expect((await call('GET', '/me', { token })).status).toBe(401);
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

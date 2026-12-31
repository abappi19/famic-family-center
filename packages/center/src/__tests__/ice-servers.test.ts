import { createHmac, randomBytes } from 'node:crypto';

import { afterEach, describe, expect, it } from 'vitest';

import { turnCredential, TURN_TTL_SECONDS } from '../services/ice-servers.service';
import { call, signUp } from './api.fixture';

const capabilities = async () => {
  process.env.FAMIC_CENTER_KEY = randomBytes(32).toString('base64url');
  return (await call('GET', '/.well-known/famic-center')).body.capabilities as string[];
};

afterEach(() => {
  delete process.env.FAMIC_CENTER_KEY;
  delete process.env.FAMIC_TURN_SECRET;
  delete process.env.FAMIC_PUBLIC_URL;
  delete process.env.FAMIC_TURN_HOST;
});

describe('GET /calls/ice-servers', () => {
  it('makes the login coturn expects from its static-auth-secret', () => {
    // From `printf '1700043200:user-1' | openssl dgst -sha1 -hmac north-wind -binary | base64`.
    expect(turnCredential('north-wind', 'user-1', 1_700_043_200)).toEqual({
      username: '1700043200:user-1',
      credential: 'xWPeGHQ1AXO5Li0bVH1JdELSh2U=',
    });
  });

  it('is for signed-in members only', async () => {
    expect((await call('GET', '/calls/ice-servers')).status).toBe(401);
  });

  it('hands out STUN alone when the center runs no TURN server', async () => {
    const { token } = await signUp();
    const { status, body } = await call('GET', '/calls/ice-servers', { token });
    expect(status).toBe(200);
    expect(body.iceServers).toEqual([{ urls: ['stun:stun.cloudflare.com:3478'] }]);
    expect(await capabilities()).not.toContain('calls:turn');
  });

  it('hands out a TURN login for this member on the center host, valid for the ttl', async () => {
    process.env.FAMIC_TURN_SECRET = 'north-wind';
    process.env.FAMIC_PUBLIC_URL = 'https://fam.example.com/functions/v1';
    const { token, user } = await signUp();
    const before = Math.floor(Date.now() / 1000);
    const { body } = await call('GET', '/calls/ice-servers', { token });

    expect(body.ttl).toBe(TURN_TTL_SECONDS);
    const [stun, turn] = body.iceServers;
    expect(stun).toEqual({ urls: ['stun:fam.example.com:3478'] });
    expect(turn.urls).toEqual([
      'turn:fam.example.com:3478?transport=udp',
      'turn:fam.example.com:3478?transport=tcp',
    ]);
    const [expiry, member] = turn.username.split(':');
    expect(member).toBe(user.id);
    expect(Number(expiry) - before).toBeGreaterThanOrEqual(TURN_TTL_SECONDS);
    expect(turn.credential).toBe(
      createHmac('sha1', 'north-wind').update(turn.username).digest('base64'),
    );
    expect(await capabilities()).toContain('calls:turn');
  });

  it('uses FAMIC_TURN_HOST for a TURN server that runs elsewhere', async () => {
    process.env.FAMIC_TURN_SECRET = 'north-wind';
    process.env.FAMIC_PUBLIC_URL = 'https://fam.example.com/functions/v1';
    process.env.FAMIC_TURN_HOST = '203.0.113.7';
    const { token } = await signUp();
    const { body } = await call('GET', '/calls/ice-servers', { token });
    expect(body.iceServers[0]).toEqual({ urls: ['stun:203.0.113.7:3478'] });
    expect(body.iceServers[1].urls).toEqual([
      'turn:203.0.113.7:3478?transport=udp',
      'turn:203.0.113.7:3478?transport=tcp',
    ]);
  });
});

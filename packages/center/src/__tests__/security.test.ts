import { describe, expect, it } from 'vitest';

import { MAX_JSON_BODY } from '../consts/http.const';
import { app } from './app.fixture';
import { GLOBAL_IP_LIMIT } from '../services/rate-limit.service';
import { call, signUp } from './api.fixture';

function hit(path: string, init: RequestInit = {}) {
  return app.handle(new Request(`http://famic.test${path}`, init));
}

describe('security headers', () => {
  it('sends hardening headers on every response, errors included', async () => {
    for (const res of [await hit('/health'), await hit('/no-such-route')]) {
      expect(res.headers.get('strict-transport-security')).toContain('max-age=');
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(res.headers.get('x-frame-options')).toBe('DENY');
      expect(res.headers.get('referrer-policy')).toBe('no-referrer');
      expect(res.headers.get('permissions-policy')).toContain('geolocation=()');
      expect(res.headers.get('content-security-policy')).toContain("default-src 'none'");
    }
  });
});

describe('CORS', () => {
  it('reflects the web origin and refuses a foreign one', async () => {
    const good = await hit('/health', { headers: { origin: 'https://famic.axonpack.dev' } });
    expect(good.headers.get('access-control-allow-origin')).toBe('https://famic.axonpack.dev');

    const bad = await hit('/health', { headers: { origin: 'https://evil.example' } });
    expect(bad.headers.get('access-control-allow-origin')).not.toBe('https://evil.example');
  });
});

describe('request hardening', () => {
  it('rejects a body larger than the JSON cap', async () => {
    const body = 'x'.repeat(MAX_JSON_BODY + 1);
    const res = await hit('/auth/signup', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'cf-connecting-ip': '5.5.5.5',
        // Cloudflare always sets this; the in-process Request does not, so declare it here.
        'content-length': String(body.length),
      },
      body,
    });
    expect(res.status).toBe(413);
  });
});

describe('rate limiting', () => {
  it('blocks past the global per-IP ceiling with a Retry-After', async () => {
    let res = new Response();
    for (let i = 0; i <= GLOBAL_IP_LIMIT; i += 1) {
      res = await hit('/no-such-route', { headers: { 'cf-connecting-ip': '9.9.9.9' } });
    }
    expect(res.status).toBe(429);
    expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(0);
  });

  it('leaves a normal family flow alone', async () => {
    const { token } = await signUp('calm');
    const statuses = [
      (await call('POST', '/families', { token, body: { name: 'Home' } })).status,
      (await call('GET', '/families', { token })).status,
      (await call('GET', '/me', { token })).status,
    ];
    expect(statuses).not.toContain(429);
  });
});

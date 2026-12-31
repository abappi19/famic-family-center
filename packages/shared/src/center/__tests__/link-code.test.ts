import { describe, expect, it } from 'vitest';

import { encodeLinkCode, parseLinkCode, sameCenter } from '../link-code.util';

describe('link code', () => {
  it('round-trips and rejects other QR codes', () => {
    expect(parseLinkCode(encodeLinkCode('abc', 'k+/='))).toEqual({ id: 'abc', publicKey: 'k+/=' });
    expect(parseLinkCode('https://example.com')).toBeNull();
    expect(parseLinkCode('famic-link:abc')).toBeNull();
  });

  it('carries the center a browser made its request on', () => {
    const code = encodeLinkCode('abc', 'k+/=', 'https://x.supabase.co/functions/v1');
    expect(code).toMatch(/^famic-link:abc:k\+\/=:[A-Za-z0-9_-]+$/);
    expect(parseLinkCode(code)).toEqual({
      id: 'abc',
      publicKey: 'k+/=',
      apiUrl: 'https://x.supabase.co/functions/v1',
    });
  });

  it('refuses a broken or non-http center part', () => {
    expect(parseLinkCode('famic-link:abc:key:!!')).toBeNull();
    expect(parseLinkCode(`famic-link:abc:key:${btoa('ftp://x')}`)).toBeNull();
  });

  it('compares centers without a trailing slash or host case', () => {
    expect(sameCenter('https://A.example/functions/v1/', 'https://a.example/functions/v1')).toBe(
      true,
    );
    expect(sameCenter('https://a.example', 'https://b.example')).toBe(false);
    expect(sameCenter('http://10.0.2.2:54321', 'http://localhost:54321')).toBe(true);
  });
});

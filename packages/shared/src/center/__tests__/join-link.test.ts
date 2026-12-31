import { describe, expect, it } from 'vitest';

import { decodeJoinCode, encodeJoinCode, joinUrl, parseJoinUrl } from '../join-link.util';

const URLS = [
  'https://abc.supabase.co/functions/v1/center',
  'http://127.0.0.1:54321/functions/v1/center',
  'https://münchen.example/ä?x=ü&y=~',
];

describe('join code', () => {
  it('round trips, with no padding or url-unsafe characters', () => {
    for (const url of URLS) {
      const code = encodeJoinCode(url);
      expect(code).toMatch(/^[A-Za-z0-9_-]+$/);
      expect(decodeJoinCode(code)).toBe(url);
    }
  });
  it('rejects garbage and non-http(s) urls', () => {
    expect(decodeJoinCode('')).toBeNull();
    expect(decodeJoinCode('!!!')).toBeNull();
    expect(decodeJoinCode('abc')).toBeNull();
    expect(decodeJoinCode(encodeJoinCode('javascript:alert(1)'))).toBeNull();
    expect(decodeJoinCode(encodeJoinCode('ftp://a.example'))).toBeNull();
    expect(decodeJoinCode(encodeJoinCode('not a url'))).toBeNull();
  });
});

describe('join url', () => {
  it('builds and parses, with and without an invite', () => {
    const url = URLS[1]!;
    expect(joinUrl(url)).toMatch(/^https:\/\/famic\.axonpack\.dev\/join\?f=[\w-]+$/);
    expect(parseJoinUrl(joinUrl(url))).toEqual({ apiUrl: url });
    expect(parseJoinUrl(joinUrl(url, 'AB-12 cd'))).toEqual({ apiUrl: url, invite: 'AB-12 cd' });
  });
  it('accepts any origin and refuses other paths and bad codes', () => {
    const code = encodeJoinCode(URLS[0]!);
    expect(parseJoinUrl(`http://localhost:8081/join?f=${code}`)).toEqual({ apiUrl: URLS[0] });
    expect(parseJoinUrl(`https://famic.axonpack.dev/other?f=${code}`)).toBeNull();
    expect(parseJoinUrl('https://famic.axonpack.dev/join?f=%%%')).toBeNull();
    expect(parseJoinUrl('https://famic.axonpack.dev/join')).toBeNull();
    expect(parseJoinUrl('nope')).toBeNull();
  });
});

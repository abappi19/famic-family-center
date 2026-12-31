import { randomBytes } from 'node:crypto';

import { describe, expect, it, vi } from 'vitest';

import { centerKeyFrom } from '../drivers/keys/env-keys.driver';
import { postgresKv } from '../drivers/kv/postgres-kv.driver';
import { storageFiles } from '../drivers/files/storage-files.driver';
import { verifies } from './center.fixture';

const hit = async (now: number) =>
  (await postgresKv.hit([{ key: 'k', windowMs: 1000, by: 1 }], now))[0];

describe('drivers', () => {
  it('counts a postgres window and starts a new one when it ends', async () => {
    expect((await hit(0))!.count).toBe(1);
    expect((await hit(500))!.count).toBe(2);
    expect(await hit(1500)).toEqual({ count: 1, resetAt: 2500 });
  });

  it('signs with the center key and names the center after it', () => {
    const key = centerKeyFrom(randomBytes(32).toString('base64url'));
    expect(key.centerId).toMatch(/^c_[a-z2-7]{26}$/);
    expect(verifies(key.publicKey, 'hello', key.sign('hello'))).toBe(true);
    expect(verifies(key.publicKey, 'other', key.sign('hello'))).toBe(false);
  });

  it('talks to Storage with the service key and signs public download links', async () => {
    const calls: [string, RequestInit][] = [];
    const fetchFn = vi.fn(async (url: string, init: RequestInit) => {
      calls.push([url, init]);
      if (url.includes('/object/sign/'))
        return Response.json({ signedURL: '/object/sign/b/a?token=t' });
      if (url.includes('/object/list/'))
        return Response.json([
          { name: 'old', id: '1', created_at: '2020-01-01T00:00:00Z' },
          { name: 'new', id: '2', created_at: '2999-01-01T00:00:00Z' },
          { name: 'avatars', id: null, created_at: '2020-01-01T00:00:00Z' },
        ]);
      return new Response('ok');
    });
    const files = storageFiles(
      { url: 'http://kong:8000', serviceKey: 'sk', bucket: 'b', publicUrl: 'https://p.example' },
      fetchFn as unknown as typeof fetch,
    );

    await files.put('a', new Uint8Array([1]));
    expect(calls[0]![0]).toBe('http://kong:8000/storage/v1/object/b/a');
    expect((calls[0]![1].headers as Record<string, string>).authorization).toBe('Bearer sk');
    expect(await files.signedUrl!('a', 60)).toBe(
      'https://p.example/storage/v1/object/sign/b/a?token=t',
    );
    expect(await files.olderThan(Date.parse('2026-01-01'))).toEqual(['old']);
    expect(await files.ready!()).toBe(true);
    const noBucket = storageFiles(
      { url: 'http://kong:8000', serviceKey: 'sk', bucket: 'b' },
      (async () => new Response('', { status: 400 })) as unknown as typeof fetch,
    );
    expect(await noBucket.ready!()).toBeNull();
  });
});

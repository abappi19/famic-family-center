import { existsSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { beforeAll, describe, expect, it, vi } from 'vitest';

import { app } from './app.fixture';

import { call, joinFamily, signUp } from './api.fixture';
import { deleteMe, useFakeGoogle } from './google.fixture';

useFakeGoogle();

// Vitest runs on Node, where Bun.Image does not exist: the re-encode is stood in by a pass-through
// that still fails on bytes that are not an image, like the real decoder.
vi.mock('../services/avatar-image.service', () => ({
  reencodeAvatar: async (bytes: Uint8Array) => {
    if (bytes.length < 8) throw new Error('decode failed');
    return bytes;
  },
}));

let dir = '';
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'famic-avatars-'));
  process.env.ATTACHMENTS_DIR = dir;
});

const JPEG = (seed: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, seed, 1, 2, 3, 4, 5]);

async function upload(token: string, bytes: Uint8Array, type = 'image/jpeg') {
  const form = new FormData();
  form.append('photo', new File([bytes], 'photo.jpg', { type }));
  // Serialized first, so the request carries a content-length like the phone's does.
  const multipart = new Response(form);
  const body = new Uint8Array(await multipart.arrayBuffer());
  const response = await app.handle(
    new Request('http://famic.test/me/avatar', {
      method: 'PUT',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': multipart.headers.get('content-type')!,
        'content-length': String(body.length),
      },
      body,
    }),
  );
  return { status: response.status, body: (await response.json()) as Record<string, any> };
}

async function fetchPhoto(token: string, userId: string, hash: string) {
  const response = await app.handle(
    new Request(`http://famic.test/users/${userId}/avatar/${hash}`, {
      headers: { authorization: `Bearer ${token}` },
    }),
  );
  return response;
}

async function family() {
  const [ana, bob, stranger] = await Promise.all(['ana', 'bob', 'str'].map((n) => signUp(n)));
  const created = await call('POST', '/families', { token: ana!.token, body: { name: 'F' } });
  await joinFamily(ana!.token, created.body.family.id, bob!);
  return { ana: ana!, bob: bob!, stranger: stranger!, familyId: created.body.family.id as string };
}

describe('profile photo', () => {
  it('stores the photo by hash and serves it to the family only', async () => {
    const { ana, bob, stranger, familyId } = await family();
    const sent = await upload(ana.token, JPEG(1));
    expect(sent.status).toBe(200);
    const hash = sent.body.user.avatarHash as string;
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(existsSync(join(dir, 'avatars', `${hash}.webp`))).toBe(true);

    const members = await call('GET', `/families/${familyId}`, { token: bob.token });
    expect(members.body.members.find((m: any) => m.id === ana.user.id).avatarHash).toBe(hash);

    const seen = await fetchPhoto(bob.token, ana.user.id, hash);
    expect(seen.status).toBe(200);
    expect(seen.headers.get('cache-control')).toContain('immutable');
    expect(new Uint8Array(await seen.arrayBuffer())).toEqual(JPEG(1));

    expect((await fetchPhoto(stranger.token, ana.user.id, hash)).status).toBe(404);
    expect((await fetchPhoto(bob.token, ana.user.id, 'a'.repeat(64))).status).toBe(404);
  });

  it('refuses what is not a JPEG, PNG or WebP, and what cannot be decoded', async () => {
    const { token } = await signUp('val');
    expect(
      (await upload(token, new TextEncoder().encode('<svg onload=x>'), 'image/svg')).status,
    ).toBe(415);
    expect((await upload(token, new Uint8Array([0xff, 0xd8, 0xff]))).status).toBe(415);
    // Over the limit: Elysia's size check (400) or ours (413), never stored.
    expect([400, 413]).toContain((await upload(token, new Uint8Array(11 * 1024 * 1024))).status);
  });

  it('takes a cropped phone photo over the 2 MB body cap the other routes keep', async () => {
    const { token } = await signUp('big');
    const photo = new Uint8Array(3 * 1024 * 1024);
    photo.set([0xff, 0xd8, 0xff, 0xe0]);
    const { status, body } = await upload(token, photo);
    expect(status).toBe(200);
    expect(body.user.avatarHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('a new photo replaces the old file, and removing it goes back to the preset', async () => {
    const { token } = await signUp('swap');
    const first = (await upload(token, JPEG(2))).body.user.avatarHash;
    const second = (await upload(token, JPEG(3))).body.user.avatarHash;
    expect(existsSync(join(dir, 'avatars', `${first}.webp`))).toBe(false);

    const removed = await call('DELETE', '/me/avatar', { token });
    expect(removed.body.user.avatarHash).toBeNull();
    expect(existsSync(join(dir, 'avatars', `${second}.webp`))).toBe(false);
  });

  it('deleting the account deletes the photo', async () => {
    const me = await signUp('gone');
    const hash = (await upload(me.token, JPEG(4))).body.user.avatarHash;
    const deleted = await deleteMe(me);
    expect(deleted.status).toBe(200);
    expect(existsSync(join(dir, 'avatars', `${hash}.webp`))).toBe(false);
  });

  it('needs a session', async () => {
    const response = await app.handle(
      new Request('http://famic.test/me/avatar', { method: 'PUT', body: new FormData() }),
    );
    expect(response.status).toBe(401);
  });
});

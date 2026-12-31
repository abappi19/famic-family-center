import { existsSync, readdirSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { beforeAll, describe, expect, it, vi } from 'vitest';

import { setDrivers } from '../drivers';
import { localFiles } from '../drivers/files/local-files.driver';
import { app } from './app.fixture';
import {
  MAX_UPLOAD_BYTES,
  purgeExpiredAttachments,
  readUpload,
} from '../services/attachment.service';

import { call, joinFamily, registerDevice, signUp } from './api.fixture';

let dir = '';
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'famic-attachments-'));
  process.env.ATTACHMENTS_DIR = dir;
});

const blob = (size = 1000) => new Uint8Array(size).map((_, i) => i % 256);

async function upload(token: string, to: string[], body: Uint8Array) {
  const response = await app.handle(
    new Request(`http://famic.test/attachments?to=${to.join(',')}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/octet-stream' },
      body,
    }),
  );
  return { status: response.status, body: (await response.json()) as Record<string, any> };
}

async function download(token: string, id: string) {
  const response = await app.handle(
    new Request(`http://famic.test/attachments/${id}`, {
      headers: { authorization: `Bearer ${token}` },
    }),
  );
  return {
    status: response.status,
    bytes: response.ok ? new Uint8Array(await response.arrayBuffer()) : null,
  };
}

/** Ana, Bob and Cy in one family, each with a device, plus a stranger. */
async function setup() {
  const [ana, bob, cy, stranger] = await Promise.all(
    ['ana', 'bob', 'cy', 'str'].map((name) => signUp(name)),
  );
  const [anaDevice, bobDevice, cyDevice, strangerDevice] = await Promise.all(
    [ana!, bob!, cy!, stranger!].map((person) => registerDevice(person.token)),
  );
  const family = await call('POST', '/families', { token: ana!.token, body: { name: 'F' } });
  await joinFamily(ana!.token, family.body.family.id, bob!);
  await joinFamily(ana!.token, family.body.family.id, cy!);
  return {
    ana: ana!,
    bob: bob!,
    cy: cy!,
    stranger: stranger!,
    anaDevice,
    bobDevice,
    cyDevice,
    strangerDevice,
  };
}

describe('attachments', () => {
  it('serves the ciphertext to each recipient and deletes it once all have acknowledged', async () => {
    const { ana, bob, cy, bobDevice, cyDevice } = await setup();
    const sent = await upload(ana.token, [bobDevice.id, cyDevice.id], blob());
    expect(sent.status).toBe(200);
    const { id } = sent.body.attachment;
    expect(existsSync(join(dir, id))).toBe(true);

    const ack = (token: string) => call('POST', `/attachments/${id}/ack`, { token });
    expect((await download(bob.token, id)).bytes).toEqual(blob());
    expect((await download(cy.token, id)).bytes).toEqual(blob());
    // Downloading alone deletes nothing: only an acknowledged copy counts.
    expect(existsSync(join(dir, id))).toBe(true);
    expect((await ack(bob.token)).status).toBe(200);
    // Bob may fetch again while Cy hasn't acknowledged.
    expect((await download(bob.token, id)).status).toBe(200);
    expect((await ack(cy.token)).status).toBe(200);

    expect(existsSync(join(dir, id))).toBe(false);
    expect((await download(bob.token, id)).status).toBe(404);
  });

  it('only lets the addressed devices fetch, and only family devices be addressed', async () => {
    const { ana, bob, cy, stranger, bobDevice, strangerDevice } = await setup();
    expect((await upload(ana.token, [strangerDevice.id], blob())).status).toBe(403);
    expect((await upload(stranger.token, [bobDevice.id], blob())).status).toBe(403);

    const { id } = (await upload(ana.token, [bobDevice.id], blob())).body.attachment;
    expect((await download(cy.token, id)).status).toBe(404);
    expect((await download(stranger.token, id)).status).toBe(404);
    expect((await download(ana.token, id)).status).toBe(404);
    expect((await download(bob.token, id)).status).toBe(200);
  });

  it('reads the whole file when the files driver has no open (a store without a disk)', async () => {
    const { ana, bob, bobDevice } = await setup();
    const { id } = (await upload(ana.token, [bobDevice.id], blob())).body.attachment;
    setDrivers({ files: { ...localFiles, open: undefined } });
    try {
      expect((await download(bob.token, id)).bytes).toEqual(blob());
    } finally {
      setDrivers({ files: localFiles });
    }
  });

  it('redirects to a signed link when the files driver hands one out', async () => {
    const { ana, bob, bobDevice } = await setup();
    const { id } = (await upload(ana.token, [bobDevice.id], blob())).body.attachment;
    setDrivers({
      files: { ...localFiles, signedUrl: async (path) => `https://store.test/${path}` },
    });
    try {
      const response = await app.handle(
        new Request(`http://famic.test/attachments/${id}`, {
          headers: { authorization: `Bearer ${bob.token}` },
        }),
      );
      expect(response.status).toBe(302);
      expect(response.headers.get('location')).toBe(`https://store.test/${id}`);
    } finally {
      setDrivers({ files: localFiles });
    }
  });

  it('refuses empty, oversized and malformed uploads', async () => {
    const { ana, bobDevice } = await setup();
    expect((await upload(ana.token, [bobDevice.id], blob(40))).status).toBe(400);
    expect((await upload(ana.token, [bobDevice.id], blob(MAX_UPLOAD_BYTES + 1))).status).toBe(413);
    expect((await upload(ana.token, ['not-a-uuid'], blob())).status).toBe(400);
    expect((await download(ana.token, 'not-a-uuid')).status).toBe(400);
  });

  it('refuses an oversized upload before reading it, and a body that grows past the cap', async () => {
    const { ana, bobDevice } = await setup();
    let pulled = 0;
    const endless = () =>
      new ReadableStream<Uint8Array>({
        pull(controller) {
          pulled += 1;
          controller.enqueue(new Uint8Array(1024 * 1024));
        },
      });
    const response = await app.handle(
      new Request(`http://famic.test/attachments?to=${bobDevice.id}`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${ana.token}`,
          'content-type': 'application/octet-stream',
          'content-length': String(MAX_UPLOAD_BYTES + 1),
        },
        body: blob(),
      }),
    );
    expect(response.status).toBe(413);

    const streamed = new Request('http://famic.test/attachments', {
      method: 'POST',
      body: endless(),
      duplex: 'half',
    } as RequestInit);
    await expect(readUpload(streamed)).rejects.toMatchObject({ status: 413 });
    expect(pulled).toBeLessThan(MAX_UPLOAD_BYTES / (1024 * 1024) + 3);
  });

  it('writes an upload to disk as it arrives and drops one that runs past the cap', async () => {
    const { ana, bobDevice } = await setup();
    const put = vi.spyOn(localFiles, 'put');
    const stream = vi.spyOn(localFiles, 'putStream');
    const sent = await upload(ana.token, [bobDevice.id], blob());
    expect(sent.status).toBe(200);
    expect(stream).toHaveBeenCalledOnce();
    expect(put).not.toHaveBeenCalled();
    expect(existsSync(join(dir, sent.body.attachment.id))).toBe(true);

    const before = readdirSync(dir);
    const endless = new ReadableStream<Uint8Array>({
      pull: (controller) => controller.enqueue(new Uint8Array(1024 * 1024)),
    });
    const response = await app.handle(
      new Request(`http://famic.test/attachments?to=${bobDevice.id}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${ana.token}` },
        body: endless,
        duplex: 'half',
      } as RequestInit),
    );
    expect(response.status).toBe(413);
    expect(readdirSync(dir)).toEqual(before);
    vi.restoreAllMocks();
  });

  it('refuses large bodies on every other route', async () => {
    const response = await app.handle(
      new Request('http://famic.test/auth/google', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'content-length': String(3 * 1024 * 1024) },
        body: '{}',
      }),
    );
    expect(response.status).toBe(413);
  });

  it('sweeps files older than 30 days', async () => {
    const { ana, bob, bobDevice } = await setup();
    const { id } = (await upload(ana.token, [bobDevice.id], blob())).body.attachment;
    expect(await purgeExpiredAttachments(Date.now() + 31 * 24 * 60 * 60 * 1000)).toBeGreaterThan(0);
    expect(existsSync(join(dir, id))).toBe(false);
    expect((await download(bob.token, id)).status).toBe(404);
  });
});

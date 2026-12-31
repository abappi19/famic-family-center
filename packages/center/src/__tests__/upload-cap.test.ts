import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '../app';
import { call, joinFamily, registerDevice, signUp } from './api.fixture';

beforeAll(async () => {
  process.env.ATTACHMENTS_DIR = await mkdtemp(join(tmpdir(), 'famic-upload-cap-'));
});

const capped = createApp({
  endpoints: { api: 'https://famic.test', realtime: { kind: 'ws', url: 'wss://famic.test/ws' } },
  drivers: {},
  maxUploadsInFlight: 1,
});

// The slot is freed after the response goes out, a tick after `handle` resolves.
const tick = () => new Promise((resolve) => setTimeout(resolve, 20));

const upload = (token: string, to: string, body: Uint8Array | ReadableStream<Uint8Array>) =>
  capped.handle(
    new Request(`http://famic.test/attachments?to=${to}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/octet-stream' },
      body,
      duplex: 'half',
    } as RequestInit),
  );

describe('uploads in flight', () => {
  it('answers 503 past the cap and frees the slot when an upload ends', async () => {
    const [ana, bob] = await Promise.all([signUp('ana'), signUp('bob')]);
    await registerDevice(ana.token);
    const bobDevice = await registerDevice(bob.token);
    const family = await call('POST', '/families', { token: ana.token, body: { name: 'F' } });
    await joinFamily(ana.token, family.body.family.id, bob);

    let finish!: () => void;
    const slow = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(1000).fill(1));
        finish = () => controller.close();
      },
    });
    const first = upload(ana.token, bobDevice.id, slow);
    await tick();

    const busy = await upload(ana.token, bobDevice.id, new Uint8Array(1000).fill(2));
    expect(busy.status).toBe(503);
    expect(busy.headers.get('retry-after')).toBe('5');

    finish();
    expect((await first).status).toBe(200);
    await tick();
    // A refused upload frees its slot too.
    expect((await upload(ana.token, bobDevice.id, new Uint8Array(1))).status).toBe(400);
    await tick();
    expect((await upload(ana.token, bobDevice.id, new Uint8Array(1000).fill(3))).status).toBe(200);
  });
});

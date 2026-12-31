import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { beforeAll, describe, expect, it } from 'vitest';

import { app } from './app.fixture';

import { call, joinFamily, registerDevice, signUp } from './api.fixture';

beforeAll(async () => {
  process.env.ATTACHMENTS_DIR = await mkdtemp(join(tmpdir(), 'famic-media-rules-'));
});

async function setup() {
  const ana = await signUp('ana');
  const bob = await signUp('bob');
  await registerDevice(ana.token);
  const bobDevice = await registerDevice(bob.token);
  const family = await call('POST', '/families', { token: ana.token, body: { name: 'F' } });
  const familyId = family.body.family.id as string;
  await joinFamily(ana.token, familyId, bob);
  return { ana, bob, bobDevice, familyId };
}

const upload = (token: string, to: string, size: number) =>
  app.handle(
    new Request(`http://famic.test/attachments?to=${to}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/octet-stream' },
      body: new Uint8Array(size),
    }),
  );

describe('family media rules', () => {
  it('lets only an admin set them, and every member reads them with the family', async () => {
    const { ana, bob, familyId } = await setup();
    const rules = { off: ['video'], maxMb: 5 };
    expect(
      (
        await call('PATCH', `/families/${familyId}`, {
          token: bob.token,
          body: { mediaRules: rules },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await call('PATCH', `/families/${familyId}`, {
          token: ana.token,
          body: { mediaRules: rules },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await call('PATCH', `/families/${familyId}`, {
          token: ana.token,
          body: { mediaRules: { maxMb: 100 } },
        })
      ).status,
    ).toBe(400);
    const listed = await call('GET', '/families', { token: bob.token });
    expect(listed.body.families[0].mediaRules).toEqual(rules);
  });

  it('refuses uploads over the family limit and batches of a turned-off kind', async () => {
    const { ana, bob, bobDevice, familyId } = await setup();
    await call('PATCH', `/families/${familyId}`, {
      token: ana.token,
      body: { mediaRules: { off: ['video'], maxMb: 5 } },
    });

    const big = await upload(bob.token, bobDevice.id, 6 * 1024 * 1024);
    expect(big.status).toBe(413);
    expect(((await big.json()) as { error: string }).error).toBe(
      'Files can be up to 5 MB in this family.',
    );
    expect((await upload(bob.token, bobDevice.id, 1000)).status).toBe(200);

    const send = (hint: string) =>
      call('POST', '/envelopes', {
        token: ana.token,
        body: { messages: [{ deviceId: bobDevice.id, ciphertext: 'opaque' }], hint },
      });
    const video = await send('video');
    expect(video.status).toBe(200);
    expect(video.body).toEqual({
      envelopes: [],
      refused: 'Videos are turned off for this family.',
    });
    expect((await send('photo')).body.envelopes).toHaveLength(1);
    const pulled = await call('GET', '/envelopes', { token: bob.token });
    expect(pulled.body.envelopes).toHaveLength(1);
  });
});

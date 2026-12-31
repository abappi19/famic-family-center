import { describe, expect, it } from 'vitest';

import { setDrivers } from '../drivers';
import { noPublish } from '../drivers/publish/none-publish.driver';
import { announceMemberEvent } from '../services/family-events.service';
import { call, joinFamily, registerDevice, signUp } from './api.fixture';

/** Everything published while `run` goes, as JSON (what a socket would read). */
async function capture(run: () => Promise<unknown>) {
  const sent: [string, any][] = [];
  setDrivers({
    publish: {
      publish: (topic, message) => sent.push([topic, JSON.parse(JSON.stringify(message))]),
    },
  });
  await run();
  await new Promise((r) => setTimeout(r, 100));
  setDrivers({ publish: noPublish });
  return sent;
}

async function setup() {
  const ana = await signUp('ana');
  const bob = await signUp('bob');
  const anaDevice = await registerDevice(ana.token);
  const bobDevice = await registerDevice(bob.token);
  const family = await call('POST', '/families', { token: ana.token, body: { name: 'F' } });
  const familyId = family.body.family.id as string;
  await joinFamily(ana.token, familyId, bob);
  await new Promise((r) => setTimeout(r, 100));
  return { ana, bob, anaDevice, bobDevice, familyId };
}

describe('realtime carries the data', () => {
  it('publishes each device its own envelope, equal to the GET /envelopes row', async () => {
    const { ana, bob, anaDevice, bobDevice } = await setup();
    const sent = await capture(() =>
      call('POST', '/envelopes', {
        token: ana.token,
        body: {
          messages: [
            { deviceId: bobDevice.id, ciphertext: 'for-bob' },
            { deviceId: anaDevice.id, ciphertext: 'for-ana' },
          ],
        },
      }),
    );

    const pulled = await call('GET', '/envelopes', { token: bob.token });
    const toBob = sent.find(([topic]) => topic === `d:${bobDevice.id}`)![1];
    expect(toBob.type).toBe('envelopes');
    expect(toBob.envelope).toEqual(pulled.body.envelopes[0]);
    const toAna = sent.find(([topic]) => topic === `d:${anaDevice.id}`)![1];
    expect(toAna.envelope.ciphertext).toBe('for-ana');
  });

  it('publishes a rename with a directory equal to the three GETs, pending only for admins', async () => {
    const { ana, bob, anaDevice, bobDevice, familyId } = await setup();
    const sent = await capture(() =>
      call('PATCH', `/families/${familyId}`, { token: ana.token, body: { name: 'Renamed' } }),
    );

    const get = async (token: string) => {
      const [families, detail, devices] = await Promise.all([
        call('GET', '/families', { token }),
        call('GET', `/families/${familyId}`, { token }),
        call('GET', `/families/${familyId}/devices`, { token }),
      ]);
      const { members, pending, role } = detail.body;
      return {
        families: families.body.families,
        family: { members, pending, role },
        devices: devices.body.devices,
      };
    };
    for (const [token, device] of [
      [ana.token, anaDevice],
      [bob.token, bobDevice],
    ] as const) {
      const message = sent.find(([topic]) => topic === `d:${device.id}`)![1];
      expect(message).toMatchObject({ type: 'family-changed', scope: 'family', familyId });
      expect(message.directory).toEqual(await get(token));
    }
    expect(sent.find(([t]) => t === `d:${bobDevice.id}`)![1].directory.families[0].name).toBe(
      'Renamed',
    );
  });

  it('has sent the admins the join request when the member event resolves', async () => {
    const { ana, anaDevice, familyId } = await setup();
    const carl = await signUp('carl');
    const invite = await call('POST', `/families/${familyId}/invites`, { token: ana.token });
    await call('POST', `/invites/${invite.body.invite.code}`, { token: carl.token });
    await new Promise((r) => setTimeout(r, 100));
    const sent: [string, any][] = [];
    setDrivers({ publish: { publish: (topic, message) => sent.push([topic, message]) } });
    // An Edge Function keeps the isolate only until this promise settles (`waitUntil`).
    await announceMemberEvent(
      familyId,
      'requested',
      carl.user.id as string,
      carl.user.id as string,
    );
    setDrivers({ publish: noPublish });
    const toAna = sent.find(([topic]) => topic === `d:${anaDevice.id}`)?.[1];
    expect(toAna?.directory.family.pending.map((m: { id: string }) => m.id)).toEqual([
      carl.user.id,
    ]);
  });
});

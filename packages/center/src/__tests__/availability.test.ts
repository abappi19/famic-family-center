import { describe, expect, it } from 'vitest';

import { setDrivers } from '../drivers';
import { noPublish } from '../drivers/publish/none-publish.driver';
import { call, joinFamily, registerDevice, signUp } from './api.fixture';

describe('availability', () => {
  it('is set from the profile, shown to the family, nudges their devices, and clears', async () => {
    const ana = await signUp('avana');
    const bob = await signUp('avbob');
    const bobDevice = await registerDevice(bob.token);
    const family = await call('POST', '/families', { token: ana.token, body: { name: 'F' } });
    const familyId = family.body.family.id;
    await joinFamily(ana.token, familyId, bob);

    const sent: string[] = [];
    setDrivers({ publish: { publish: (topic) => sent.push(topic) } });
    const set = await call('PATCH', '/me', { token: ana.token, body: { availability: 'busy' } });
    expect(set.body.user.availability).toBe('busy');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(sent).toContain(`d:${bobDevice.id}`);
    setDrivers({ publish: noPublish });

    const detail = await call('GET', `/families/${familyId}`, { token: bob.token });
    expect(detail.body.members.find((m: { id: string }) => m.id === ana.user.id).availability).toBe(
      'busy',
    );

    await call('PATCH', '/me', { token: ana.token, body: { availability: null } });
    const after = await call('GET', `/families/${familyId}`, { token: bob.token });
    expect(after.body.members.find((m: { id: string }) => m.id === ana.user.id).availability).toBe(
      null,
    );
    expect(
      (await call('PATCH', '/me', { token: ana.token, body: { availability: 'gone' } })).status,
    ).toBe(400);
  });
});

import { describe, expect, it } from 'vitest';

import { setDrivers } from '../drivers';
import { noPublish } from '../drivers/publish/none-publish.driver';
import { call, joinFamily, registerDevice, signUp } from './api.fixture';

describe('profile name', () => {
  it('nudges the family devices when a name changes, and the new name is in the member list', async () => {
    const ana = await signUp('pnana');
    const bob = await signUp('pnbob');
    const bobDevice = await registerDevice(bob.token);
    const family = await call('POST', '/families', { token: ana.token, body: { name: 'F' } });
    const familyId = family.body.family.id;
    await joinFamily(ana.token, familyId, bob);

    const sent: string[] = [];
    setDrivers({ publish: { publish: (topic) => sent.push(topic) } });
    await call('PATCH', '/me', { token: ana.token, body: { fullName: 'Ana Renamed' } });
    await new Promise((resolve) => setTimeout(resolve, 50));
    setDrivers({ publish: noPublish });
    expect(sent).toContain(`d:${bobDevice.id}`);

    const detail = await call('GET', `/families/${familyId}`, { token: bob.token });
    expect(detail.body.members.find((m: { id: string }) => m.id === ana.user.id).fullName).toBe(
      'Ana Renamed',
    );
  });
});

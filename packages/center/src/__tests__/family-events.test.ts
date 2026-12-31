import { describe, expect, it } from 'vitest';

import { setDrivers } from '../drivers';
import { noPublish } from '../drivers/publish/none-publish.driver';
import { call, joinFamily, registerDevice, signUp } from './api.fixture';

describe('family change events', () => {
  it('announces nothing after a read or a todo or sync write', async () => {
    const ana = await signUp('ana');
    const bob = await signUp('bob');
    await registerDevice(bob.token);
    const family = await call('POST', '/families', { token: ana.token, body: { name: 'F' } });
    const id = family.body.family.id as string;
    await joinFamily(ana.token, id, bob);

    await new Promise((r) => setTimeout(r, 50));
    const sent: [string, string][] = [];
    setDrivers({
      publish: {
        publish: (topic, message) =>
          sent.push([topic, JSON.stringify({ ...message, seq: undefined })]),
      },
    });
    await call('GET', `/families/${id}/todos`, { token: ana.token });
    await call('POST', `/families/${id}/todos/lists`, {
      token: ana.token,
      body: { name: 'Shop', personal: false },
    });
    await call('POST', `/families/${id}/sync`, { token: ana.token, body: { ops: [] } });
    await new Promise((r) => setTimeout(r, 50));
    setDrivers({ publish: noPublish });

    // Todos and expenses travel as envelopes now, so a write there announces nothing.
    expect(sent).toEqual([]);
  });
});

import { describe, expect, it } from 'vitest';

import { setDrivers } from '../drivers';
import { noPublish } from '../drivers/publish/none-publish.driver';
import { relayTyping, relayViewing } from '../services/live-hint.service';
import { call, joinFamily, registerDevice, signUp } from './api.fixture';

describe('typing relay', () => {
  it('reaches family members’ devices only, and stops past the rate', async () => {
    const ana = await signUp('ana');
    const bob = await signUp('bob');
    const stranger = await signUp('str');
    const anaDevice = await registerDevice(ana.token);
    const bobDevice = await registerDevice(bob.token);
    const strangerDevice = await registerDevice(stranger.token);
    const family = await call('POST', '/families', { token: ana.token, body: { name: 'F' } });
    await joinFamily(ana.token, family.body.family.id, bob);

    // Let the join's family-changed message land before listening.
    await new Promise((r) => setTimeout(r, 50));
    const sent: [string, string][] = [];
    setDrivers({
      publish: { publish: (topic, message) => sent.push([topic, JSON.stringify(message)]) },
    });
    const sender = { userId: ana.user.id, deviceId: anaDevice.id };
    await relayTyping(sender, 'thread', [bob.user.id, stranger.user.id, ana.user.id]);

    expect(sent).toEqual([
      [
        `d:${bobDevice.id}`,
        JSON.stringify({ type: 'typing', userId: ana.user.id, conversationId: 'thread' }),
      ],
    ]);
    expect(sent.some(([topic]) => topic.includes(strangerDevice.id))).toBe(false);

    for (let i = 0; i < 40; i++) await relayTyping(sender, 'thread', [bob.user.id]);
    expect(sent).toHaveLength(30);
    setDrivers({ publish: noPublish });
  });

  it('relays "has this chat open" to family members only, with its own rate', async () => {
    const ana = await signUp('ana2');
    const bob = await signUp('bob2');
    const stranger = await signUp('str2');
    const anaDevice = await registerDevice(ana.token);
    const bobDevice = await registerDevice(bob.token);
    await registerDevice(stranger.token);
    const family = await call('POST', '/families', { token: ana.token, body: { name: 'F' } });
    await joinFamily(ana.token, family.body.family.id, bob);

    // Let the join's family-changed message land before listening.
    await new Promise((r) => setTimeout(r, 50));
    const sent: [string, string][] = [];
    setDrivers({
      publish: { publish: (topic, message) => sent.push([topic, JSON.stringify(message)]) },
    });
    const sender = { userId: ana.user.id, deviceId: anaDevice.id };
    await relayTyping(sender, 'thread', [bob.user.id]);
    await relayViewing(sender, 'thread', [bob.user.id, stranger.user.id], true);
    await relayViewing(sender, 'thread', [bob.user.id], false);

    expect(sent.slice(1)).toEqual([
      [
        `d:${bobDevice.id}`,
        JSON.stringify({
          type: 'viewing',
          userId: ana.user.id,
          conversationId: 'thread',
          on: true,
        }),
      ],
      [
        `d:${bobDevice.id}`,
        JSON.stringify({
          type: 'viewing',
          userId: ana.user.id,
          conversationId: 'thread',
          on: false,
        }),
      ],
    ]);
    setDrivers({ publish: noPublish });
  });
});

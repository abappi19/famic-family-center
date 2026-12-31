import { describe, expect, it } from 'vitest';

import { setDrivers } from '../drivers';
import { noPublish } from '../drivers/publish/none-publish.driver';
import { publishTo } from '../services/delivery.service';
import { registerDevice, signUp } from './api.fixture';

describe('device message seq', () => {
  it('rises by one per device, and an oversized message goes out as a nudge', async () => {
    const ana = await signUp('ana');
    const bob = await signUp('bob');
    const a = await registerDevice(ana.token);
    const b = await registerDevice(bob.token);
    const sent: [string, any][] = [];
    setDrivers({ publish: { publish: (topic, message) => sent.push([topic, message]) } });

    await publishTo([a.id, b.id], { type: 'envelopes' });
    await publishTo([a.id], { type: 'envelopes' });
    await publishTo([a.id], { type: 'envelopes', envelope: { ciphertext: 'x'.repeat(200_001) } });
    setDrivers({ publish: noPublish });

    const seqs = (id: string) => sent.filter(([t]) => t === `d:${id}`).map(([, m]) => m.seq);
    expect(seqs(a.id)).toEqual([1, 2, 3]);
    expect(seqs(b.id)).toEqual([1]);
    expect(sent.at(-1)![1]).toEqual({ type: 'envelopes', seq: 3 });
  });
});

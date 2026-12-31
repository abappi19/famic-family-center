import { describe, expect, it } from 'vitest';

import { call, registerDevice, signUp } from './api.fixture';

describe('device replacement', () => {
  it('replaces the old device when the same session registers another', async () => {
    const { token } = await signUp('twice');
    const old = await registerDevice(token);
    const next = await registerDevice(token);

    const list = (await call('GET', '/devices', { token })).body.devices;
    expect(list.map((d: { id: string }) => d.id)).toEqual([next.id]);
    expect(list.map((d: { id: string }) => d.id)).not.toContain(old.id);
    expect((await call('GET', '/me', { token })).body.device.id).toBe(next.id);
  });
});

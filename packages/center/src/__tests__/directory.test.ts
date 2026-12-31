import { describe, expect, it } from 'vitest';

import { capabilitiesOf } from '../services/center-capabilities.service';
import { loadSettings } from '../services/center-settings.service';
import { call, registerDevice, signUp } from './api.fixture';
import { makeFamily } from './family.fixture';

describe('GET /v1/directory', () => {
  it('answers the three directory GETs in one, as each would', async () => {
    const { familyId, members } = await makeFamily(2);
    const [owner, member] = [members[0]!, members[1]!];
    await registerDevice(owner.token);
    await registerDevice(member.token);

    for (const { token } of [owner, member]) {
      const { status, body } = await call('GET', '/v1/directory', { token });
      expect(status).toBe(200);
      const families = await call('GET', '/families', { token });
      const detail = await call('GET', `/families/${familyId}`, { token });
      const devices = await call('GET', `/families/${familyId}/devices`, { token });
      expect(body).toEqual({
        families: families.body.families,
        family: {
          members: detail.body.members,
          pending: detail.body.pending,
          role: detail.body.role,
        },
        devices: devices.body.devices,
      });
    }
  });

  it('answers only the families for someone with no active family', async () => {
    const lone = await signUp('lone');
    const { body } = await call('GET', '/v1/directory', { token: lone.token });
    expect(body).toEqual({ families: [] });
  });

  it('is in the descriptor’s capabilities', async () => {
    expect(capabilitiesOf(await loadSettings())).toContain('directory');
  });
});

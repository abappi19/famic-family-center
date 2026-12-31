import { describe, expect, it } from 'vitest';

import { generateIdentity, safetyNumber } from '../index';

function deviceKeys() {
  const identity = generateIdentity();
  return { signingKey: identity.signing.publicKey, identityKey: identity.identity.publicKey };
}

describe('safety number', () => {
  const a = { userId: 'a', devices: [deviceKeys()] };
  const b = { userId: 'b', devices: [deviceKeys()] };

  it('is the same from both sides, 60 digits in groups of five', () => {
    const number = safetyNumber(a, b);
    expect(number).toBe(safetyNumber(b, a));
    expect(number.replace(/ /g, '')).toMatch(/^\d{60}$/);
  });

  it('changes when a device is added', () => {
    const more = { ...b, devices: [...b.devices, deviceKeys()] };
    expect(safetyNumber(a, more)).not.toBe(safetyNumber(a, b));
  });

  it('changes when only the identity key is swapped', () => {
    const swapped = {
      ...b,
      devices: [{ ...b.devices[0]!, identityKey: deviceKeys().identityKey }],
    };
    expect(safetyNumber(a, swapped)).not.toBe(safetyNumber(a, b));
  });
});

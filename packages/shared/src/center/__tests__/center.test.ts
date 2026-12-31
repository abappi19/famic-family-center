import { describe, expect, it } from 'vitest';

import { canonicalJson } from '../descriptor.type';
import {
  type DeviceMessage,
  deviceTopic,
  familyTopic,
  parseTopic,
  REALTIME_PROTOCOL,
  userTopic,
} from '../realtime.type';

describe('canonicalJson', () => {
  it('is the same whatever the key order', () => {
    const a = { b: 1, a: { d: [1, { z: 1, y: 2 }], c: null } };
    const b = { a: { c: null, d: [1, { y: 2, z: 1 }] }, b: 1 };
    expect(canonicalJson(a)).toBe(canonicalJson(b));
    expect(canonicalJson(a)).toBe('{"a":{"c":null,"d":[1,{"y":2,"z":1}]},"b":1}');
  });

  it('drops undefined keys', () => {
    expect(canonicalJson({ a: undefined, b: 'x' })).toBe('{"b":"x"}');
  });
});

describe('topics', () => {
  it('round-trip through parseTopic', () => {
    expect(parseTopic(deviceTopic('x1'))).toEqual({ kind: 'device', id: 'x1' });
    expect(parseTopic(userTopic('u:1'))).toEqual({ kind: 'user', id: 'u:1' });
    expect(parseTopic(familyTopic('f1'))).toEqual({ kind: 'family', id: 'f1' });
    expect(parseTopic('x:1')).toBeNull();
    expect(parseTopic('d:')).toBeNull();
  });
});

describe('realtime protocol 2', () => {
  it('keeps the old nudge shapes valid', () => {
    const old: DeviceMessage[] = [
      { type: 'envelopes' },
      { type: 'family-changed', scope: 'family' },
      { type: 'signed-out' },
    ];
    expect(REALTIME_PROTOCOL).toBe(2);
    expect(old).toHaveLength(3);
  });
});

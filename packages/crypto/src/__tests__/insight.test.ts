import { describe, expect, it } from 'vitest';

import {
  encodePayload,
  InvalidPayloadError,
  parsePayload,
  policyCategory,
  withAppDetail,
  type ChatPayload,
  type InsightReadings,
} from '../index';

const base = { id: '01JH8Z3Q4R000ABCDEF', conversationId: 'direct:a:b', sentAt: 1 };

const readings: InsightReadings = {
  presence: { battery: 0.5, charging: true },
  device: {
    volume: { media: 0.3, ring: 0.6, alarm: 0.9, notification: 0.2 },
    ringer: 'vibrate',
    network: 'wifi',
  },
  location: { lat: 12.34, lng: 56.78, accuracy: 20 },
  screenTime: { todayMs: 3_600_000, weekMs: 10_000_000, byHour: Array(24).fill(1000) },
  media: { todayMs: 120_000 },
  appUsage: { appCount: 7, launches: 30 },
  appDetail: { apps: [{ app: 'com.x', label: 'X', foregroundMs: 5000, launches: 3 }] },
  // A category the policy declined, and one the device couldn't read.
};

describe('insight request/response payloads', () => {
  it('round-trips a request and a full response', () => {
    const payloads: ChatPayload[] = [
      { ...base, kind: 'insight-request', categories: ['presence', 'location', 'media'] },
      { ...base, kind: 'insight-response', requestId: base.id, readings },
      {
        ...base,
        kind: 'insight-response',
        volunteered: true,
        readings: { location: 'declined', presence: 'unavailable' },
      },
      {
        ...base,
        kind: 'insight-response',
        volunteered: true,
        alert: 'low-battery',
        readings: { presence: { battery: 0.14, charging: false } },
      },
    ];
    for (const payload of payloads) expect(parsePayload(encodePayload(payload))).toEqual(payload);
  });

  it('refuses malformed requests and responses', () => {
    const bad: unknown[] = [
      { ...base, kind: 'insight-request', categories: [] },
      { ...base, kind: 'insight-request', categories: ['presence', 'presence'] },
      { ...base, kind: 'insight-request', categories: ['nope'] },
      { ...base, kind: 'insight-response', readings: {} },
      { ...base, kind: 'insight-response', readings: { nope: 'declined' } },
      { ...base, kind: 'insight-response', readings: { presence: { battery: 2, charging: true } } },
      { ...base, kind: 'insight-response', readings: { presence: 'maybe' } },
      { ...base, kind: 'insight-response', alert: 'nope', readings: { presence: 'unavailable' } },
      {
        ...base,
        kind: 'insight-response',
        readings: { screenTime: { todayMs: 1, weekMs: 1, byHour: [1, 2, 3] } },
      },
    ];
    for (const payload of bad)
      expect(() => parsePayload(JSON.stringify(payload))).toThrow(InvalidPayloadError);
  });
});

describe('App usage as one category', () => {
  it('reads time per app through the App usage policy, and asks for both halves', () => {
    expect(policyCategory('appDetail')).toBe('appUsage');
    expect(policyCategory('presence')).toBe('presence');
    expect(withAppDetail(['presence', 'appUsage'])).toEqual(['presence', 'appUsage', 'appDetail']);
    expect(withAppDetail(['appUsage', 'appDetail'])).toEqual(['appUsage', 'appDetail']);
    expect(withAppDetail(['location'])).toEqual(['location']);
  });
});

describe('newer readings next to older apps', () => {
  it('puts newer categories in `more`, which an older app ignores, and reads them back as one list', () => {
    const request: ChatPayload = {
      ...base,
      kind: 'insight-request',
      categories: ['presence', 'clock'],
    };
    const wire = JSON.parse(encodePayload(request));
    expect(wire.categories).toEqual(['presence']);
    expect(wire.more).toEqual(['clock']);
    expect(parsePayload(JSON.stringify(wire))).toMatchObject({ categories: ['presence', 'clock'] });

    const onlyNew = JSON.parse(
      encodePayload({ ...base, kind: 'insight-request', categories: ['storage'] } as ChatPayload),
    );
    expect(onlyNew).toMatchObject({ categories: ['storage'] });
    expect(onlyNew.more).toBeUndefined();
  });

  it('splits an answer the same way, and checks the newer readings', () => {
    const readings: InsightReadings = {
      presence: { battery: 0.5, charging: false },
      clock: { timeZone: 'Asia/Dhaka', offsetMin: 360, nextAlarm: null },
      activity: 'update',
    };
    const wire = JSON.parse(
      encodePayload({ ...base, kind: 'insight-response', readings } as ChatPayload),
    );
    expect(Object.keys(wire.readings)).toEqual(['presence']);
    expect(Object.keys(wire.more)).toEqual(['clock', 'activity']);
    expect(parsePayload(JSON.stringify(wire))).toMatchObject({ readings });

    const bad = { ...wire, more: { clock: { timeZone: 'X', offsetMin: 9999 } } };
    expect(() => parsePayload(JSON.stringify(bad))).toThrow(InvalidPayloadError);
  });
});

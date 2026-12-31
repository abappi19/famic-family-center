import type { AdminMeta, CenterSettings } from '../..';
import { describe, expect, it } from 'vitest';

import { checkMeta, deriveApiUrl } from '../add-center.util';
import { toFormValues, toPatch, wizardPatch } from '../settings-form.util';
import { formatBytes, usageLevel } from '../usage.util';
import { nextStep, previousStep, stepsFor } from '../wizard.util';

const meta: AdminMeta = {
  centerId: 'c_1',
  name: 'x',
  version: '1',
  protocol: { min: 1, max: 1 },
  capabilities: [],
  claimed: true,
};

describe('deriveApiUrl', () => {
  it('adds the function path to a Supabase URL', () => {
    expect(deriveApiUrl(' https://abc.supabase.co/ ')).toBe('https://abc.supabase.co/functions/v1');
    expect(deriveApiUrl('http://127.0.0.1:54321')).toBe('http://127.0.0.1:54321/functions/v1');
  });
  it('keeps an exact API URL ending in /functions/v1', () => {
    expect(deriveApiUrl('https://abc.supabase.co/functions/v1/')).toBe(
      'https://abc.supabase.co/functions/v1',
    );
  });
  it('refuses plain http except on localhost, and junk', () => {
    expect(deriveApiUrl('http://a.example')).toBeNull();
    expect(deriveApiUrl('not a url')).toBeNull();
  });
});

describe('checkMeta', () => {
  it('accepts a center on this protocol', () => expect(checkMeta(meta)).toBeNull());
  it('refuses a protocol mismatch', () => {
    expect(checkMeta({ ...meta, protocol: { min: 2, max: 3 } })).toMatch(/newer/);
    expect(checkMeta({ ...meta, protocol: { min: 0, max: 0 } })).toMatch(/too old/);
  });
});

describe('wizard steps', () => {
  it('skips steps the center has no capability for', () => {
    expect(stepsFor([])).toEqual(['name', 'access', 'family', 'invite']);
    expect(stepsFor(['attachments', 'push:gateway'])).toHaveLength(6);
  });
  it('stops at both ends', () => {
    const steps = stepsFor([]);
    expect(previousStep(steps, 'name')).toBe('name');
    expect(nextStep(steps, 'invite')).toBe('invite');
    expect(nextStep(steps, 'name')).toBe('access');
  });
});

describe('settings patch', () => {
  const current: CenterSettings = {
    name: 'A',
    slug: null,
    icon: null,
    accent: '#5b7db1',
    description: '',
    signup: 'invite',
    createFamily: 'operator',
    families: 'single',
    maxMembers: 12,
    attachments: true,
    maxUploadBytes: 25 * 1024 * 1024,
    retentionDays: 0,
    pushGateway: false,
    allowedOrigins: [],
    gifs: false,
    linkPreviews: true,
  };
  it('is empty when nothing changed, and carries bytes for a changed upload cap', () => {
    expect(toPatch(toFormValues(current), current)).toEqual({});
    expect(toPatch({ ...toFormValues(current), name: 'B', uploadMb: 10 }, current)).toEqual({
      name: 'B',
      maxUploadBytes: 10 * 1024 * 1024,
    });
  });
});

describe('usage', () => {
  it('formats bytes', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
    expect(formatBytes(400 * 1024 * 1024)).toBe('400 MB');
  });
  it('warns at 80% and 95%, never without a limit', () => {
    expect(usageLevel(79, 100)).toBe('ok');
    expect(usageLevel(80, 100)).toBe('warn');
    expect(usageLevel(95, 100)).toBe('alarm');
    expect(usageLevel(5, null)).toBe('ok');
  });
});

describe('wizard patch', () => {
  it('writes nothing when Continue is pressed on an untouched step', () => {
    const s = {
      name: 'A',
      attachments: true,
      maxUploadBytes: 25 * 1024 * 1024,
      signup: 'invite',
      families: 'single',
    } as CenterSettings;
    const values = {
      name: 'A',
      attachments: true,
      uploadMb: 25,
      signup: 'invite',
      families: 'single',
    } as const;
    expect(wizardPatch(values, s)).toEqual({});
    expect(wizardPatch({ ...values, name: 'B' }, s)).toEqual({ name: 'B' });
  });
});

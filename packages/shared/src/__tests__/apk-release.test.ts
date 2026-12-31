import { describe, expect, it } from 'vitest';

import { manifestToApk, type UpdateManifest } from '../apk-release.util';

const manifest: UpdateManifest = {
  schemaVersion: 1,
  versionName: '1.14.0',
  versionCode: 11400,
  tag: 'v1.14.0',
  apk: 'famic-1.14.0.apk',
  size: 61234567,
  sha256: 'AB'.repeat(32),
  publishedAt: '2026-12-30T10:00:00Z',
  notes: '- one',
  extra: 'ignored',
} as UpdateManifest;

describe('manifestToApk', () => {
  it('builds the download URL from the tag and file name', () => {
    expect(manifestToApk(manifest, 'o/r')).toEqual({
      version: '1.14.0',
      url: 'https://github.com/o/r/releases/download/v1.14.0/famic-1.14.0.apk',
      size: 61234567,
      sha256: 'ab'.repeat(32),
      notes: '- one',
      publishedAt: '2026-12-30T10:00:00Z',
    });
  });

  it.each([
    ['a newer schema', { schemaVersion: 2 }],
    ['no sha256', { sha256: undefined }],
    ['a short sha256', { sha256: 'abc' }],
    ['a size of 0', { size: 0 }],
    ['no file name', { apk: '' }],
  ])('throws on %s', (_n, over) => {
    expect(() => manifestToApk({ ...manifest, ...over } as UpdateManifest, 'o/r')).toThrow();
  });
});

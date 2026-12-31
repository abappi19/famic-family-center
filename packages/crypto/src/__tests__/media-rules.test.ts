import { describe, expect, it } from 'vitest';

import { isMediaAllowed, maxBytesOf, mediaKindOfHint, tooLargeMessage } from '../media-rules.util';

const MB = 1024 * 1024;

describe('media rules', () => {
  it('allows everything when the family set nothing', () => {
    expect(isMediaAllowed(null, 'video')).toBe(true);
    expect(isMediaAllowed({}, 'photo')).toBe(true);
    expect(maxBytesOf(undefined)).toBe(25 * MB);
  });

  it('maps push hints to rules, live location under location', () => {
    expect(mediaKindOfHint('video')).toBe('video');
    expect(mediaKindOfHint('live-location')).toBe('location');
    expect(mediaKindOfHint('message')).toBeNull();
    expect(mediaKindOfHint(undefined)).toBeNull();
  });

  it('never lets a family raise the cap past 25 MB', () => {
    expect(maxBytesOf({ maxMb: 100 })).toBe(25 * MB);
    expect(tooLargeMessage({ maxMb: 100 })).toBe('Files can be up to 25 MB.');
  });
});

import { describe, expect, it } from 'vitest';

import { policyCategory, withAppDetail } from '../index';

describe('App usage as one category', () => {
  it('reads time per app through the App usage policy, and asks for both halves', () => {
    expect(policyCategory('appDetail')).toBe('appUsage');
    expect(policyCategory('presence')).toBe('presence');
    expect(withAppDetail(['presence', 'appUsage'])).toEqual(['presence', 'appUsage', 'appDetail']);
    expect(withAppDetail(['appUsage', 'appDetail'])).toEqual(['appUsage', 'appDetail']);
    expect(withAppDetail(['location'])).toEqual(['location']);
  });
});

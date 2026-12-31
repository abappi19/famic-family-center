import { describe, expect, it } from 'vitest';

import { ageBand, defaultRule, mayEdit } from '../sharing-policy.util';

describe('sharing policy rules', () => {
  const now = new Date('2026-06-15T12:00:00Z');

  it('turns 13 and 18 on the birthday itself', () => {
    expect(ageBand('2013-06-16', now)).toBe('under13');
    expect(ageBand('2013-06-15', now)).toBe('teen');
    expect(ageBand('2008-06-15', now)).toBe('adult');
  });

  it('locks presence for a spouse and parents, and forces an under-13 child to auto-answer a parent', () => {
    expect(defaultRule('parent', 'adult', 'presence')).toEqual({ access: 'auto', locked: true });
    expect(defaultRule('spouse', 'adult', 'screenTime')).toEqual({ access: 'auto', locked: false });
    expect(defaultRule('sibling', 'teen', 'presence')).toEqual({ access: 'off', locked: false });
    expect(defaultRule('parent', 'under13', 'appDetail')).toEqual({
      access: 'auto',
      locked: false,
    });
    expect(defaultRule('parent', 'teen', 'media').access).toBe('off');
    expect(defaultRule('parent', 'teen', 'screenTime').access).toBe('auto');
    expect(defaultRule('parent', 'teen', 'appUsage').access).toBe('off');
    // Steps ask for a permission on the member's phone, so nobody gets them by default.
    expect(defaultRule('spouse', 'adult', 'activity').access).toBe('off');
    expect(defaultRule('parent', 'under13', 'activity').access).toBe('off');
    expect(defaultRule('spouse', 'adult', 'clock').access).toBe('auto');
    expect(defaultRule('parent', 'adult', 'screenTime').access).toBe('off');
  });

  it('hands editing to parents only under 13', () => {
    expect(mayEdit('self', 'under13')).toBe(false);
    expect(mayEdit('parent', 'under13')).toBe(true);
    expect(mayEdit('parent', 'teen')).toBe(false);
  });
});

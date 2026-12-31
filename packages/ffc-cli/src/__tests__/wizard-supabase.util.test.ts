import { describe, expect, it } from 'vitest';

import { passwordRefused } from '../wizard-supabase.util.ts';

describe('passwordRefused', () => {
  it('flags a refused password', () => {
    expect(passwordRefused('FATAL: password authentication failed for user "postgres"')).toBe(true);
    expect(passwordRefused('failed SASL auth (SQLSTATE 28P01)')).toBe(true);
  });

  it('ignores errors that say nothing about the password', () => {
    expect(passwordRefused('IPv6 is not supported on your current network')).toBe(false);
    expect(passwordRefused('connection refused')).toBe(false);
  });
});

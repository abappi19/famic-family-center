import pkg from '../../package.json';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { call } from './api.fixture';

afterEach(() => {
  delete process.env.FAMIC_VERSION;
  delete process.env.FAMIC_CENTER_KEY;
  vi.resetModules();
});

describe('the center version', () => {
  it('is the package version until a release stamps one', async () => {
    const { CENTER_VERSION } = await import('../consts/center.const');
    expect(CENTER_VERSION).toBe(pkg.version);
  });

  it('is the stamped release version when one is set', async () => {
    process.env.FAMIC_VERSION = '2.3.4';
    vi.resetModules();
    const { CENTER_VERSION } = await import('../consts/center.const');
    expect(CENTER_VERSION).toBe('2.3.4');
  });

  it('is what the served descriptor reports', async () => {
    process.env.FAMIC_CENTER_KEY = 'a'.repeat(43);
    const { body } = await call('GET', '/.well-known/famic-center');
    expect(body.version).toBe(pkg.version);
  });
});

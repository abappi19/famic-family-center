import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { parseOptions } from '../args.util.ts';
import { editionFor, pickEdition, type ServerFacts } from '../edition.util.ts';

const MB = 1024 ** 2;
const box = (memoryMb: number, more: Partial<ServerFacts> = {}): ServerFacts => ({
  os: 'linux',
  arch: 'x64',
  memory: memoryMb * MB,
  cpus: 2,
  freeDisk: 20 * 1024 * MB,
  ...more,
});

describe('pickEdition', () => {
  it.each([
    [512, 'lite'],
    [1024, 'lite'],
    [1535, 'lite'],
    [1536, 'full'],
    [4096, 'full'],
  ])('%i MB gets %s', (memory, edition) => {
    expect(pickEdition(box(memory)).edition).toBe(edition);
  });

  it('says why in one line, and how to choose the other', () => {
    expect(pickEdition(box(512)).reason).toBe(
      'Small server, so the lite center: 512 MB of memory, 2 CPUs, under the 1.5 GB the full stack needs. Pass --edition full to use the full stack.',
    );
  });

  it('follows --edition, but refuses full under 1 GB', () => {
    expect(pickEdition(box(4096), 'lite').edition).toBe('lite');
    expect(pickEdition(box(1024), 'full').edition).toBe('full');
    expect(() => pickEdition(box(512), 'full')).toThrow(/at least 1 GB/);
  });

  it('keeps the full stack off Linux and off other architectures, and refuses lite there', () => {
    expect(pickEdition(box(512 * 48, { os: 'darwin', arch: 'arm64' })).edition).toBe('full');
    expect(pickEdition(box(1024, { arch: 'arm' })).edition).toBe('full');
    expect(() => pickEdition(box(512, { arch: 'arm' }), 'lite')).toThrow(/x64 and arm64/);
    expect(() => pickEdition(box(512, { os: 'darwin' }), 'lite')).toThrow(/Linux only/);
  });

  it('needs about 1 GB of free disk for lite', () => {
    expect(() => pickEdition(box(512, { freeDisk: 300 * MB }))).toThrow(/1 GB of free disk/);
  });
});

describe('the edition on the command line and on updates', () => {
  afterEach(() => {
    delete process.env.FFC_HOME;
  });

  it('takes --edition with --server only, and lite with any reach', () => {
    expect(parseOptions(['deploy', '--server', '--edition', 'lite', '--name', 'R'])).toMatchObject({
      edition: 'lite',
    });
    expect(() => parseOptions(['deploy', '--local', '--edition', 'lite'])).toThrow(/--edition/);
    expect(() => parseOptions(['deploy', '--server', '--edition', 'tiny'])).toThrow(/--edition/);
    expect(
      parseOptions([
        'deploy',
        '--server',
        '--edition',
        'lite',
        '--reach',
        'funnel',
        '--domain',
        'a.b',
        '--name',
        'R',
      ]),
    ).toMatchObject({ edition: 'lite', reach: 'funnel' });
  });

  it('keeps the edition a server already runs, and refuses switching it', () => {
    const home = mkdtempSync(join(tmpdir(), 'ffc-edition-'));
    process.env.FFC_HOME = home;
    expect(editionFor(undefined, box(512)).edition).toBe('lite');
    mkdirSync(join(home, 'server'));
    writeFileSync(join(home, 'server', '.env'), '');
    expect(editionFor(undefined, box(1200)).edition).toBe('full');
    expect(() => editionFor('lite', box(1200))).toThrow(/already runs the full center/);
  });
});

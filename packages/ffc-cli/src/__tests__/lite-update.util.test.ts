import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { litePaths } from '../lite-files.util.ts';
import {
  currentLite,
  downloadLite,
  latestLite,
  pruneLite,
  switchLite,
} from '../lite-update.util.ts';

const home = () => litePaths(mkdtempSync(join(tmpdir(), 'ffc-lite-')));
const release = (p: ReturnType<typeof litePaths>, version: string, at = Date.now() / 1000) => {
  mkdirSync(join(p.releases, version), { recursive: true });
  writeFileSync(join(p.releases, version, 'famic-center'), version);
  utimesSync(join(p.releases, version), at, at);
};

const bin = new TextEncoder().encode('binary');
const sum = createHash('sha256').update(bin).digest('hex');
const files: Record<string, unknown> = {
  'https://github.com/abappi19/famic-family-center/releases/download/lite-latest/lite.json': {
    version: '0.2.0',
    tag: 'lite-v0.2.0',
    assets: { 'linux-x64': { name: 'famic-center-lite-0.2.0-linux-x64', sha256: sum } },
  },
  'https://github.com/abappi19/famic-family-center/releases/download/lite-v0.2.0/famic-center-lite-0.2.0-linux-x64':
    bin,
};
const fakeFetch = (async (url: string) => {
  const body = files[url];
  if (!body) return new Response(null, { status: 404 });
  return body instanceof Uint8Array ? new Response(body) : Response.json(body);
}) as typeof fetch;

describe('lite releases', () => {
  it('finds the newest build for the architecture through lite.json', async () => {
    expect(await latestLite('x64', fakeFetch)).toEqual({
      version: '0.2.0',
      url: 'https://github.com/abappi19/famic-family-center/releases/download/lite-v0.2.0/famic-center-lite-0.2.0-linux-x64',
      sha256: sum,
    });
    await expect(latestLite('arm64', fakeFetch)).rejects.toThrow(/no build for linux-arm64/);
  });

  it('downloads into releases/<version> only when the sha256 matches', async () => {
    const p = home();
    const r = await latestLite('x64', fakeFetch);
    await expect(downloadLite(p, { ...r, sha256: 'bad' }, fakeFetch)).rejects.toThrow(/sha256/);
    expect(existsSync(join(p.releases, '0.2.0', 'famic-center'))).toBe(false);
    await downloadLite(p, r, fakeFetch);
    expect(existsSync(join(p.releases, '0.2.0', 'famic-center'))).toBe(true);
  });

  it('switches current and keeps it when the center comes up healthy', async () => {
    const p = home();
    release(p, '0.1.0');
    release(p, '0.2.0');
    let restarts = 0;
    await switchLite(
      p,
      '0.1.0',
      async () => restarts++,
      async () => true,
    );
    await switchLite(
      p,
      '0.2.0',
      async () => restarts++,
      async () => true,
    );
    expect(currentLite(p)).toBe('0.2.0');
    expect(restarts).toBe(2);
  });

  it('rolls back to the release that ran before when the new one fails its health check', async () => {
    const p = home();
    release(p, '0.1.0');
    release(p, '0.2.0');
    await switchLite(
      p,
      '0.1.0',
      async () => {},
      async () => true,
    );
    let restarts = 0;
    await expect(
      switchLite(
        p,
        '0.2.0',
        async () => restarts++,
        async () => false,
      ),
    ).rejects.toThrow(/0.1.0 runs again/);
    expect(currentLite(p)).toBe('0.1.0');
    expect(restarts).toBe(2);
  });

  it('keeps the newest three releases and the running one', () => {
    const p = home();
    ['0.1.0', '0.2.0', '0.3.0', '0.4.0', '0.5.0'].forEach((v, i) => release(p, v, 1000 + i));
    release(p, '0.0.9', 10);
    // The running one is old, and stays.
    return switchLite(
      p,
      '0.0.9',
      async () => {},
      async () => true,
    ).then(() => {
      pruneLite(p);
      expect(readdirSync(p.releases).sort()).toEqual(['0.0.9', '0.3.0', '0.4.0', '0.5.0']);
    });
  });
});

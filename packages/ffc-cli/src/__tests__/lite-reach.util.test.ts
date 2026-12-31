import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { parseOptions } from '../args.util.ts';
import { makeContext } from '../context.util.ts';
import { litePaths } from '../lite-files.util.ts';
import { liteSteps, savedLite } from '../lite-steps.util.ts';

const calls: string[][] = [];
vi.mock('../run.util.ts', () => ({
  exec: async (bin: string, args: string[]) => {
    calls.push([bin, ...args]);
    return '/usr/bin/cloudflared\n';
  },
}));

let socketOpens: true | null = true;
vi.mock('../local-realtime.util.ts', () => ({ wsOpens: async () => socketOpens }));

const steps = (reach: string) => {
  const o = parseOptions(
    ['deploy', '--server', '--edition', 'lite', '--domain', 'f.example.com', '--name', 'R'].concat([
      '--reach',
      reach,
    ]),
  );
  return liteSteps(makeContext(o, process.cwd(), '<staged>'), () => {});
};
const titles = (reach: string) => steps(reach).map((s) => s.title);

let home: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'ffc-lite-reach-'));
  process.env.FFC_HOME = home;
  calls.length = 0;
});
afterEach(() => {
  delete process.env.FFC_HOME;
  delete process.env.FAMIC_TUNNEL_TOKEN;
});

describe('lite reach', () => {
  it('installs Caddy and coturn only with Caddy', () => {
    expect(titles('caddy')[1]).toContain('postgresql, caddy, coturn');
    expect(titles('tunnel')[1]).toBe('Install postgresql (apt)');
    expect(titles('funnel')[1]).toBe('Install postgresql (apt)');
  });

  it('keeps no TURN secret and no relay behind a tunnel or Funnel', async () => {
    for (const reach of ['tunnel', 'funnel']) {
      process.env.FAMIC_TUNNEL_TOKEN = 'tok';
      const all = steps(reach);
      await all.find((s) => s.title.startsWith('Make the center keys'))?.run();
      const env = readFileSync(litePaths(join(home, 'lite')).env, 'utf8');
      expect(env).not.toContain('FAMIC_TURN_SECRET');
      expect(env).toContain(`FAMIC_REACH=${reach}`);
      expect(env).toContain('FAMIC_UPLOADS=on\nFAMIC_UPLOAD_CAP=25');
      expect(env).toContain(`TRUST_PROXY=${reach === 'tunnel' ? 'cloudflare' : 'xff'}`);
    }
  });

  it('writes the tunnel token for cloudflared and starts only it in front', async () => {
    process.env.FAMIC_TUNNEL_TOKEN = 'tok';
    const all = steps('tunnel');
    await all.find((s) => s.title.startsWith('Make the center keys'))?.run();
    await all.find((s) => s.title.startsWith('Write the tunnel token'))?.run();
    expect(readFileSync(litePaths(join(home, 'lite')).cloudflared, 'utf8')).toBe(
      'TUNNEL_TOKEN=tok\n',
    );
    expect(calls.some((c) => c.join(' ').includes('famic-cloudflared.service'))).toBe(true);
    expect(calls.some((c) => c.join(' ').includes('Caddyfile'))).toBe(false);
  });

  it('reads the saved reach back for the wizard', async () => {
    process.env.FAMIC_TUNNEL_TOKEN = 'tok';
    await steps('funnel')
      .find((s) => s.title.startsWith('Make the center keys'))
      ?.run();
    expect(savedLite()).toEqual({ domain: 'f.example.com', reach: 'funnel' });
  });

  it('names the way in to check when the live socket does not answer', async () => {
    const check = (reach: string) =>
      steps(reach).find((s) => s.title.startsWith('Check the live socket'))!;
    socketOpens = true;
    await expect(Promise.resolve(check('tunnel').run())).resolves.toBeUndefined();
    socketOpens = null;
    await expect(Promise.resolve(check('tunnel').run())).rejects.toThrow(
      'journalctl -u famic-cloudflared',
    );
    await expect(Promise.resolve(check('funnel').run())).rejects.toThrow('tailscale funnel status');
    await expect(Promise.resolve(check('caddy').run())).rejects.toThrow('ports 80 and 443');
  });

  it('turns off the previous way in only when the reach changed', async () => {
    const env = litePaths(join(home, 'lite')).env;
    const run = async (before: string, domain: string, now: string) => {
      mkdirSync(join(home, 'lite'), { recursive: true });
      writeFileSync(
        env,
        `DATABASE_URL=postgres://x\nFAMIC_REACH=${before}\nFAMIC_PUBLIC_URL=https://${domain}\n`,
      );
      process.env.FAMIC_TUNNEL_TOKEN = 'tok';
      calls.length = 0;
      const all = steps(now);
      await all.find((s) => s.title.startsWith('Make the center keys'))?.run();
      await all.find((s) => s.title.startsWith('Turn off the way in'))?.run();
      return calls.map((c) => c.join(' ').replace(/^sudo /, ''));
    };
    expect(await run('caddy', 'f.example.com', 'caddy')).toEqual([]);
    expect(await run('caddy', 'f.example.com', 'tunnel')).toEqual([
      'systemctl disable --now caddy coturn',
    ]);
    expect(await run('tunnel', 'f.example.com', 'funnel')).toEqual([
      'systemctl disable --now famic-cloudflared',
      'rm -f /etc/systemd/system/famic-cloudflared.service',
    ]);
    expect(await run('funnel', 'm.ts.net:8443', 'caddy')).toEqual([
      'tailscale funnel --https=8443 off',
    ]);
  });
});

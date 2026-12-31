import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { text } from '@clack/prompts';

import { DOMAIN } from './args.util.ts';
import { ffcHome } from './context.util.ts';
import { has } from './machine.util.ts';
import { act, answer, check, fail, tag, wizardRun } from './milestone.util.ts';

const TUNNEL = 'famic-center';
const RELEASES = 'https://github.com/cloudflare/cloudflared/releases/latest/download';

/** Brew on a Mac, else the release binary into FFC_HOME/bin, which no sudo needs. */
function installCloudflared() {
  if (process.platform === 'darwin')
    return act(2, 'Installing cloudflared', 'brew', ['install', 'cloudflared']);
  const bin = join(ffcHome(), 'bin');
  const arch = process.arch === 'arm64' ? 'arm64' : 'amd64';
  if (!wizardRun.dry) mkdirSync(bin, { recursive: true });
  const ok = act(2, 'Installing cloudflared', 'curl', [
    '-fsSL',
    '-o',
    join(bin, 'cloudflared'),
    `${RELEASES}/cloudflared-linux-${arch}`,
  ]);
  if (ok && !wizardRun.dry) chmodSync(join(bin, 'cloudflared'), 0o755);
  process.env.PATH = `${bin}:${process.env.PATH}`;
  return ok;
}

const cf = (...args: string[]) => spawnSync('cloudflared', args, { encoding: 'utf8' });

/**
 * A named tunnel to the hostname the user picks: cloudflared (installed if missing), its login, the
 * tunnel and its DNS route. The tunnel itself runs as a container beside the stack; its token is
 * handed to the deploy in FAMIC_TUNNEL_TOKEN.
 */
export async function prepareTunnel(): Promise<string> {
  if (!has('cloudflared') && !installCloudflared())
    fail(
      'Installing cloudflared failed. Install it (developers.cloudflare.com/cloudflare-one), then run the same line again.',
    );
  await check(2, 'Checking cloudflared', () =>
    has('cloudflared')
      ? `${cf('--version').stdout.trim().split(' (')[0]} found`
      : 'cloudflared would be installed',
  );
  const cert = process.env.TUNNEL_ORIGIN_CERT ?? join(homedir(), '.cloudflared', 'cert.pem');
  if (existsSync(cert))
    await check(2, 'Checking the Cloudflare login', () => 'Logged in to Cloudflare');
  else if (
    !act(
      2,
      'Log in to Cloudflare: your browser opens; pick the domain the center goes under',
      'cloudflared',
      ['tunnel', 'login'],
    )
  )
    fail(
      'Logging in to Cloudflare failed. Run cloudflared tunnel login, then run the same line again.',
    );

  const host = answer(
    await text({
      message: `${tag(2)} Hostname for the center, on a domain in your Cloudflare account`,
      placeholder: 'family.example.com',
      validate: (v) =>
        DOMAIN.test(v?.trim().toLowerCase() ?? '') && v?.includes('.') && !v.includes(':')
          ? undefined
          : 'That is not a hostname, like family.example.com.',
    }),
  )
    .trim()
    .toLowerCase();

  const listed = cf('tunnel', 'list', '-o', 'json', '-n', TUNNEL);
  const exists = listed.status === 0 && JSON.parse(listed.stdout || '[]').length > 0;
  if (exists) await check(2, `Checking the tunnel ${TUNNEL}`, () => `Tunnel ${TUNNEL} found`);
  else if (!act(2, `Creating the tunnel ${TUNNEL}`, 'cloudflared', ['tunnel', 'create', TUNNEL]))
    fail(
      `Creating the tunnel failed. Run cloudflared tunnel create ${TUNNEL}, then run the same line again.`,
    );
  if (
    !act(2, `Pointing ${host} at the tunnel`, 'cloudflared', [
      'tunnel',
      'route',
      'dns',
      '--overwrite-dns',
      TUNNEL,
      host,
    ])
  )
    fail(
      `Adding the DNS record failed. Check ${host} is on a domain in your Cloudflare account, then run the same line again.`,
    );

  if (!wizardRun.dry) {
    const token = cf('tunnel', 'token', TUNNEL);
    if (token.status !== 0 || !token.stdout.trim())
      fail(`Reading the tunnel's token failed:\n${token.stderr}`);
    process.env.FAMIC_TUNNEL_TOKEN = token.stdout.trim();
  }
  return host;
}

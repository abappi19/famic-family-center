import { spawnSync } from 'node:child_process';
import { userInfo } from 'node:os';

import { log, select } from '@clack/prompts';

import type { Reach } from './args.util.ts';
import { cloudVm, ownsIp, publicIp } from './machine.util.ts';
import { act, answer, check, fail, tag, wizardRun } from './milestone.util.ts';
import { prepareCaddy } from './reach-caddy.util.ts';
import { prepareFunnel } from './reach-funnel.util.ts';
import { prepareTunnel } from './reach-tunnel.util.ts';
import { DOCKER_INSTALL } from './server-steps.util.ts';

const composeVersion = () => {
  const r = spawnSync('docker', ['compose', 'version', '--short'], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
};

const quote = (a: string) => `'${a.replaceAll("'", "'\\''")}'`;

/** Docker with Compose, installed with Docker's own script on Linux when missing. */
export async function prepareDocker() {
  if (!composeVersion()) {
    if (process.platform !== 'linux')
      fail(
        'This needs Docker with Compose (or Podman with its Docker socket). Install it, then run the same line again.',
      );
    // Not under a spinner: sudo may ask for a password.
    act(2, 'Installing Docker', 'sh', ['-c', DOCKER_INSTALL]);
  }
  await check(2, 'Checking Docker', () => {
    const v = composeVersion();
    if (!v)
      throw new Error(
        `Docker with Compose is missing. Run ${DOCKER_INSTALL}, then run the same line again.`,
      );
    return `Docker Compose ${v} found`;
  });
  if (
    spawnSync('docker', ['info'], { stdio: 'ignore' }).status === 0 ||
    process.platform !== 'linux'
  )
    return;
  // A non-root user (ubuntu on a fresh VPS) can't reach the daemon Docker's script just installed.
  // Join the docker group, then run this same command again under it: a new group only applies to
  // a new login, which `sg` gives without logging out.
  const user = userInfo().username;
  if (!act(2, `Letting ${user} use Docker`, 'sudo', ['usermod', '-aG', 'docker', user]))
    fail(`Add ${user} to the docker group (sudo usermod -aG docker ${user}), then log in again.`);
  if (wizardRun.dry) return;
  const r = spawnSync('sg', ['docker', '-c', process.argv.map(quote).join(' ')], {
    stdio: 'inherit',
  });
  process.exit(r.status ?? 1);
}

/** Milestone 6 for this machine: Docker, its address, and how phones reach the center. */
export async function prepareServer(lite = false): Promise<{ domain: string; reach: Reach }> {
  if (!lite) await prepareDocker();
  let ip = null as string | null;
  let direct = false;
  await check(2, 'Finding how the internet reaches this machine', async () => {
    ip = await publicIp();
    if (!ip)
      throw new Error(
        'This machine is offline. Connect it to the internet, then run the same line again.',
      );
    if (ownsIp(ip)) direct = true;
    else if (await cloudVm()) {
      direct = true;
      return `Public IP ${ip} (a cloud server: open ports 80 and 443 in its provider's firewall)`;
    }
    return direct ? `Public IP ${ip}` : `Behind a router (the internet sees ${ip})`;
  });
  // The lite center gets its certificate through Caddy and runs coturn, which a tunnel can't carry.
  if (lite) {
    if (!direct)
      fail(
        'The lite center needs a public IP: this machine is behind a router. Run it on a VPS, or on a machine with at least 1.5 GB of memory to use the full stack with a tunnel.',
      );
    return { domain: await prepareCaddy(ip ?? ''), reach: 'caddy' };
  }
  if (!direct)
    log.warn(
      `${tag(2)} This machine has no public IP, so phones reach it through a tunnel. While it sleeps or is off, your family can't send messages or sync.`,
    );
  log.info(
    `${tag(2)} Cloudflare Tunnel needs a domain on a Cloudflare account. Tailscale Funnel needs none.`,
  );
  const reach = answer(
    await select<Reach>({
      message: `${tag(2)} How phones reach it`,
      initialValue: direct ? 'caddy' : 'funnel',
      options: [
        ...(direct
          ? [
              {
                value: 'caddy' as const,
                label: 'Its own address, with a free certificate',
                hint: "Caddy and Let's Encrypt",
              },
            ]
          : []),
        {
          value: 'tunnel',
          label: 'Cloudflare Tunnel',
          hint: 'a hostname on a domain in your Cloudflare account',
        },
        { value: 'funnel', label: 'Tailscale Funnel', hint: 'a free <machine>.ts.net address' },
      ],
    }),
  );
  const domain =
    reach === 'caddy'
      ? await prepareCaddy(ip ?? '')
      : reach === 'tunnel'
        ? await prepareTunnel()
        : await prepareFunnel();
  return { domain, reach };
}

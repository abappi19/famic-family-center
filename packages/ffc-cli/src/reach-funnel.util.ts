import { spawnSync } from 'node:child_process';

import { portUser } from './machine.util.ts';
import { act, check, fail } from './milestone.util.ts';
import { GATEWAY_PORT } from './server-files.util.ts';

const FUNNEL_PORTS = [443, 8443, 10000];

const json = (...args: string[]) => {
  const r = spawnSync('tailscale', [...args, '--json'], { encoding: 'utf8' });
  try {
    return r.status === 0 ? JSON.parse(r.stdout) : null;
  } catch {
    return null;
  }
};

/**
 * Tailscale Funnel to `target` (the gateway, or the lite center) on localhost: logged in, Funnel allowed for this machine, and the
 * first Funnel port nothing else serves on. Returns `<machine>.ts.net[:port]`.
 */
export async function prepareFunnel(target = GATEWAY_PORT): Promise<string> {
  let name = '';
  await check(2, 'Checking Tailscale', () => {
    const status = json('status');
    if (!status)
      throw new Error(
        'Tailscale is not installed. Install it from tailscale.com/download, run tailscale up, then run the same line again.',
      );
    if (status.BackendState !== 'Running')
      throw new Error(
        'Tailscale is not logged in. Run tailscale up, then run the same line again.',
      );
    name = String(status.Self?.DNSName ?? '').replace(/\.$/, '');
    if (!('funnel' in (status.Self?.CapMap ?? {})))
      throw new Error(
        'Funnel is off for this machine. Turn it on at https://login.tailscale.com/admin/acls (the funnel attribute), then run the same line again.',
      );
    return `Logged in as ${name}, Funnel allowed`;
  });
  const local = target === GATEWAY_PORT ? await portUser(target) : null;
  if (local)
    fail(
      `Port ${target} is in use by ${local}: the center's gateway listens there for Funnel. Stop it or pick Cloudflare Tunnel, then run the same line again.`,
    );
  // A port another Serve or Funnel already uses is left alone.
  const used = Object.keys(json('serve', 'status')?.TCP ?? {}).map(Number);
  const port = FUNNEL_PORTS.find((p) => !used.includes(p));
  if (!port)
    fail(
      `Funnel's ports (${FUNNEL_PORTS.join(', ')}) are all in use on this machine. Free one with tailscale serve reset, or pick Cloudflare Tunnel.`,
    );
  const ok = act(
    2,
    `Turning on Funnel: https://${name}${port === 443 ? '' : `:${port}`} to the center`,
    'tailscale',
    ['funnel', '--bg', `--https=${port}`, `http://127.0.0.1:${target}`],
  );
  if (!ok)
    fail(
      `Turning on Funnel failed. Run tailscale funnel status to see why, then run the same line again.`,
    );
  return port === 443 ? name : `${name}:${port}`;
}

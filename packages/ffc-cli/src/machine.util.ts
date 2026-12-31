import { spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { networkInterfaces } from 'node:os';

/** The address the internet sees this machine at, or null when offline. */
export async function publicIp(): Promise<string | null> {
  const res = await fetch('https://api.ipify.org', { signal: AbortSignal.timeout(5000) }).catch(
    () => null,
  );
  const ip = ((await res?.text().catch(() => '')) ?? '').trim();
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(ip) ? ip : null;
}

/** True when the public address is on one of this machine's own interfaces: no router in between. */
export const ownsIp = (ip: string) =>
  Object.values(networkInterfaces()).some((list) => list?.some((a) => a.address === ip));

/**
 * True on a cloud VM (AWS, Lightsail, GCP, Azure, DigitalOcean, Hetzner...): its public IP is mapped
 * 1:1 onto a private address, so `ownsIp` is false, yet ports opened in the provider's firewall
 * reach it. They all answer at the link-local metadata address; a home router doesn't.
 */
export async function cloudVm(): Promise<boolean> {
  const res = await fetch('http://169.254.169.254/', { signal: AbortSignal.timeout(1500) }).catch(
    () => null,
  );
  return !!res;
}

/** The program listening on a TCP port, or null when the port is free. */
export async function portUser(port: number): Promise<string | null> {
  const r = spawnSync('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-Fc'], {
    encoding: 'utf8',
  });
  const name = /^c(.+)$/m.exec(r.stdout ?? '')?.[1];
  if (name) return name;
  // lsof shows only this user's programs without root; trying the port catches the rest. A
  // privileged port this user can't bind (EACCES) is left for Docker, which can.
  return new Promise((resolve) => {
    const s = createServer()
      .once('error', (e: NodeJS.ErrnoException) =>
        resolve(e.code === 'EADDRINUSE' ? 'another program' : null),
      )
      .once('listening', () => s.close(() => resolve(null)))
      .listen(port, '0.0.0.0');
  });
}

/** `bin --version` succeeded. */
export const has = (bin: string) => spawnSync(bin, ['--version'], { stdio: 'ignore' }).status === 0;

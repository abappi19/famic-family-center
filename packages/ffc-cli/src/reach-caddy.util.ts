import { lookup } from 'node:dns/promises';

import { text } from '@clack/prompts';

import { DOMAIN } from './args.util.ts';
import { portUser } from './machine.util.ts';
import { answer, check, tag } from './milestone.util.ts';

/** Caddy gets the certificate itself: ports 80 and 443 free, and a domain that points here. */
export async function prepareCaddy(ip: string): Promise<string> {
  await check(2, 'Checking ports 80 and 443 are free', async () => {
    for (const port of [80, 443]) {
      const user = await portUser(port);
      if (user)
        throw new Error(
          `Port ${port} is in use by ${user}: stop it or pick Cloudflare Tunnel, then run the same line again.`,
        );
    }
    return 'Ports 80 and 443 are free';
  });
  const suggested = `${ip}.sslip.io`;
  const domain = answer(
    await text({
      message: `${tag(2)} Domain for the center (point it at ${ip}, or keep the free sslip.io name)`,
      placeholder: suggested,
      defaultValue: suggested,
      validate: (v) =>
        DOMAIN.test((v || suggested).trim().toLowerCase())
          ? undefined
          : 'That is not a domain name.',
    }),
  )
    .trim()
    .toLowerCase();
  const host = domain || suggested;
  await check(2, `Checking ${host} points here`, async () => {
    const found = await lookup(host.split(':')[0] as string).catch(() => null);
    if (found?.address !== ip)
      throw new Error(
        `${host} points at ${found?.address ?? 'nothing'}, not ${ip}. Add an A record for it with ${ip}, wait a minute, then run the same line again.`,
      );
    return `${host} points at ${ip}`;
  });
  return host;
}

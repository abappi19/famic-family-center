import { spawnSync } from 'node:child_process';

import { log, text } from '@clack/prompts';

import { DOMAIN } from './args.util.ts';
import { publicIpDomain } from './deploy.util.ts';
import { answer, check, fail, tag } from './milestone.util.ts';
import { DOCKER_INSTALL } from './server-steps.util.ts';

const composeVersion = () => {
  const r = spawnSync('docker', ['compose', 'version', '--short'], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
};

/** Milestone 2 for your own server: Docker (installed on Linux if missing) and the domain. */
export async function prepareServer(): Promise<string> {
  if (!composeVersion()) {
    if (process.platform !== 'linux')
      fail('This needs Docker with Compose. Install it, then run this again.');
    // Not under a spinner: sudo may ask for a password.
    log.step(`${tag(2)} Installing Docker (${DOCKER_INSTALL})`);
    spawnSync('sh', ['-c', DOCKER_INSTALL], { stdio: 'inherit' });
  }
  await check(2, 'Checking Docker', () => {
    const v = composeVersion();
    if (!v)
      throw new Error(
        `Docker with Compose is missing. Run ${DOCKER_INSTALL}, then run this again.`,
      );
    return `Docker Compose ${v} found`;
  });
  const suggested = await publicIpDomain().catch(() => '');
  const domain = answer(
    await text({
      message: `${tag(2)} Domain for the center (point it at this server, or keep the free sslip.io name)`,
      placeholder: suggested || 'family.example.com',
      defaultValue: suggested,
      validate: (v) =>
        DOMAIN.test((v || suggested).trim().toLowerCase())
          ? undefined
          : 'That is not a domain name.',
    }),
  );
  return (domain || suggested).trim().toLowerCase();
}

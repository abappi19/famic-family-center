import { existsSync, statfsSync } from 'node:fs';
import { availableParallelism, totalmem } from 'node:os';
import { dirname } from 'node:path';

import { ffcHome } from './context.util.ts';

export type Edition = 'lite' | 'full';

/** What the edition is picked from, read on the server itself (the SSH path runs ffc there too). */
export type ServerFacts = {
  os: string;
  arch: string;
  memory: number;
  cpus: number;
  freeDisk: number;
};

const GIB = 1024 ** 3;
/** Under this the full stack has no room for traffic or an image pull, so lite is picked. */
export const LITE_BELOW = 1.5 * GIB;
/** Under this the full stack can't run at all. */
export const FULL_REFUSED_BELOW = 1 * GIB;
export const LITE_DISK = 1 * GIB;
export const LITE_ARCHES = ['x64', 'arm64'];

export function serverFacts(): ServerFacts {
  // The folder may not exist yet on a fresh server: measure the nearest one that does.
  let dir = ffcHome();
  while (!existsSync(dir)) dir = dirname(dir);
  const { bavail, bsize } = statfsSync(dir);
  return {
    os: process.platform,
    arch: process.arch,
    memory: totalmem(),
    cpus: availableParallelism(),
    freeDisk: bavail * bsize,
  };
}

const size = (bytes: number) =>
  bytes < GIB ? `${Math.round(bytes / 1024 ** 2)} MB` : `${(bytes / GIB).toFixed(1)} GB`;

/**
 * Which edition runs on this server, and the one line that says why. `flag` is `--edition`; without
 * it a server under 1.5 GB gets lite. Throws a message for the user when the choice can't run here.
 */
export function pickEdition(f: ServerFacts, flag?: Edition): { edition: Edition; reason: string } {
  const liteFits = f.os === 'linux' && LITE_ARCHES.includes(f.arch);
  const edition = flag ?? (liteFits && f.memory < LITE_BELOW ? 'lite' : 'full');
  const machine = `${size(f.memory)} of memory, ${f.cpus} CPU${f.cpus === 1 ? '' : 's'}`;
  if (edition === 'full') {
    if (f.memory < FULL_REFUSED_BELOW)
      throw new Error(
        `This server has ${size(f.memory)} of memory and the full stack needs at least 1 GB. ${
          liteFits
            ? 'Leave out --edition full to install the lite center'
            : 'The lite center needs Linux on x64 or arm64'
        } (see apps/family-center/docs/capacity.md).`,
      );
    return { edition, reason: `Full stack: ${machine}.` };
  }
  if (f.os !== 'linux') throw new Error('The lite center runs on Linux only.');
  if (!LITE_ARCHES.includes(f.arch))
    throw new Error(`The lite center is built for x64 and arm64, and this server is ${f.arch}.`);
  if (f.freeDisk < LITE_DISK)
    throw new Error(
      `The lite center needs about 1 GB of free disk, and ${ffcHome()} has ${size(f.freeDisk)}.`,
    );
  return {
    edition,
    reason: flag
      ? `Lite center (--edition lite): ${machine}.`
      : `Small server, so the lite center: ${machine}, under the 1.5 GB the full stack needs. Pass --edition full to use the full stack.`,
  };
}

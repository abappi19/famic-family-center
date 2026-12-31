import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { wizard } from './wizard.util.ts';

const USAGE = `Run the install line: curl -fsSL https://famic.axonpack.dev/install.sh | bash
(to see what it would change first: ... | bash -s -- --dry-run)`;

/** `ffc.js`: the wizard at a terminal. `--dry-run` is its only option. */
export async function main(args: string[]) {
  const here = dirname(fileURLToPath(import.meta.url));
  try {
    const dry = args.length === 1 && args[0] === '--dry-run';
    if ((!args.length || dry) && process.stdin.isTTY) await wizard(here, dry);
    else
      throw new Error(
        'ffc has no commands or flags other than --dry-run, and it needs a terminal.',
      );
  } catch (e) {
    console.error(`${(e as Error).message}\n${USAGE}`);
    process.exitCode = 1;
  }
}

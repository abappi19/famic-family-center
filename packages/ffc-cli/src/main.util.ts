import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseOptions, USAGE } from './args.util.ts';
import { deploy } from './deploy.util.ts';
import { wizard } from './wizard.util.ts';

/** `ffc`: the wizard with no arguments at a terminal, else the command the arguments name. */
export async function main(args: string[]) {
  const here = dirname(fileURLToPath(import.meta.url));
  if (args.includes('--help') || args.includes('-h')) return void console.log(USAGE);
  try {
    const dry = args.length === 1 && args[0] === '--dry-run';
    if ((!args.length || dry) && process.stdin.isTTY) await wizard(here, dry);
    else await deploy(parseOptions(args), here);
  } catch (e) {
    console.error(`${(e as Error).message}\n${USAGE}`);
    process.exitCode = 1;
  }
}

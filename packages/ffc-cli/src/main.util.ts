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
    if (!args.length && process.stdin.isTTY) await wizard(here);
    else await deploy(parseOptions(args), here);
  } catch (e) {
    console.error(`${(e as Error).message}\n${USAGE}`);
    process.exitCode = 1;
  }
}

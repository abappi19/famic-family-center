import { spawnSync } from 'node:child_process';

import { cancel, isCancel, log, spinner } from '@clack/prompts';

// install.sh runs milestones 1 to FFC_STEP (tools, Bun, download, dependencies) and passes the
// count on, so the wizard's numbers carry on from there.
const offset = Number(process.env.FFC_STEP ?? 0);
const total = Number(process.env.FFC_STEPS ?? offset + 4);

/** `[6/8]`: the wizard's milestone n (1 to 4) as the whole run numbers it. */
export const tag = (n: number) => `[${offset + n}/${total}]`;
export const fromInstaller = offset > 0;

/** `ffc --dry-run`: the wizard checks and asks as usual, and prints what it would change. */
export const wizardRun = { dry: false };

/**
 * A command that changes something outside the center (a login, a tunnel, Funnel, an install),
 * run with the terminal attached. In a dry run it is printed instead, and reported as done.
 */
export function act(n: number, why: string, bin: string, args: string[]): boolean {
  const line = [bin, ...args].join(' ');
  if (wizardRun.dry) {
    log.info(`${tag(n)} ${why}. Dry run, not run: ${line}`);
    return true;
  }
  log.step(`${tag(n)} ${why}`);
  return spawnSync(bin, args, { stdio: 'inherit' }).status === 0;
}

/** Stops the run with the reason and the fix, as install.sh does. */
export function fail(message: string): never {
  cancel(message);
  process.exit(1);
}

/** A prompt's answer, or the end of the run when the user pressed Ctrl+C or Esc. */
export function answer<T>(value: T): Exclude<T, symbol> {
  if (isCancel(value)) {
    cancel('Stopped. Nothing was changed.');
    process.exit(0);
  }
  return value as Exclude<T, symbol>;
}

/** One check under milestone n: a spinner while `run` works, then the line it returns. */
export async function check(n: number, running: string, run: () => Promise<string> | string) {
  const s = spinner();
  s.start(`${tag(n)} ${running}`);
  try {
    s.stop(`${tag(n)} ${await run()}`);
  } catch (e) {
    s.error(`${tag(n)} ${running}`);
    fail((e as Error).message);
  }
}

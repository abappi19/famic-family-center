import { spawnSync } from 'node:child_process';

import { log, text } from '@clack/prompts';

import { answer, check, fail, tag, wizardRun } from './milestone.util.ts';

export const INSTALL_LINE = 'curl -fsSL https://famic.axonpack.dev/install.sh | bash';

/**
 * A VPS: checks SSH reaches it with a key, shows what it is, then runs the same install line there
 * with the terminal attached, so its questions come up here.
 */
export async function viaSsh(): Promise<never> {
  const target = answer(
    await text({
      message: `${tag(1)} The server to set up, as user@host`,
      placeholder: 'root@203.0.113.7',
      validate: (v) =>
        /^[\w.-]+@[\w.:-]+$/.test(v?.trim() ?? '') ? undefined : 'Type it as user@host.',
    }),
  ).trim();
  await check(2, `Connecting to ${target}`, () => {
    const r = spawnSync(
      'ssh',
      [
        '-o',
        'BatchMode=yes',
        '-o',
        'ConnectTimeout=10',
        target,
        'uname -sm; nproc 2>/dev/null || sysctl -n hw.ncpu',
      ],
      { encoding: 'utf8' },
    );
    if (r.status !== 0) {
      const why = r.stderr.trim().split('\n').pop() ?? '';
      throw new Error(
        /permission denied/i.test(why)
          ? `SSH can't log in to ${target} with a key: ${why}\nAdd your key with ssh-copy-id ${target}, then run the same line again.`
          : `SSH can't reach ${target}: ${why}\nCheck the address and that SSH runs there (ssh ${target} works), then run the same line again.`,
      );
    }
    const [os, cpus] = r.stdout.trim().split('\n');
    return `${target}: ${os}, ${cpus} CPUs`;
  });
  const args = ['-t', target, wizardRun.dry ? `${INSTALL_LINE} -s -- --dry-run` : INSTALL_LINE];
  if (wizardRun.dry) {
    log.info(
      `${tag(2)} Dry run, not run: ssh ${args.map((a) => (a.includes(' ') ? `'${a}'` : a)).join(' ')}`,
    );
    process.exit(0);
  }
  console.log(`── on ${target} ──`);
  const r = spawnSync('ssh', args, { stdio: 'inherit' });
  console.log(`── back on this machine ──`);
  if (r.status !== 0)
    fail(`The install on ${target} stopped (exit ${r.status}). Its reason is above.`);
  process.exit(0);
}

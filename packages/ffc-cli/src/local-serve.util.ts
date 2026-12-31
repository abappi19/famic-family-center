import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { q } from './run.util.ts';

/** Stops the last `functions serve` this project started, then starts it again with the secrets. */
export function restartLocalServe(projectDir: string, secretsFile: string, env: NodeJS.ProcessEnv) {
  const pidFile = join(projectDir, '.local-functions.pid');
  if (existsSync(pidFile)) {
    try {
      process.kill(Number(readFileSync(pidFile, 'utf8')));
    } catch {
      /* already stopped */
    }
  }
  const log = join(projectDir, '.local-functions.log');
  const child = spawnSync(
    'sh',
    [
      '-c',
      `nohup supabase functions serve --no-verify-jwt --env-file ${q(secretsFile)} --workdir ${q(projectDir)} >${q(log)} 2>&1 & echo $!`,
    ],
    { env, encoding: 'utf8' },
  );
  writeFileSync(pidFile, child.stdout.trim());
}

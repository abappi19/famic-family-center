import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { newRealtimeJwk } from './keys.util.ts';

/**
 * The local stack trusts a realtime key only if it is listed in `auth.signing_keys_path`, and it
 * reads that file at start. So the key is made first, kept in `.local-secrets.env` (which the
 * deploy reuses), and copied to `.local-signing-keys.json`. Returns true if the file changed.
 */
export function ensureLocalSigningKey(projectDir: string): boolean {
  const envFile = join(projectDir, '.local-secrets.env');
  const lines = existsSync(envFile)
    ? readFileSync(envFile, 'utf8').split('\n').filter(Boolean)
    : [];
  let line = lines.find((l) => l.startsWith('FAMIC_REALTIME_JWK='));
  if (!line) {
    line = `FAMIC_REALTIME_JWK=${newRealtimeJwk()}`;
    writeFileSync(envFile, `${[...lines, line].join('\n')}\n`, { mode: 0o600 });
  }
  const jwk = JSON.parse(line.slice('FAMIC_REALTIME_JWK='.length));
  const next = `${JSON.stringify([{ ...jwk, key_ops: ['sign', 'verify'] }], null, 2)}\n`;
  const file = join(projectDir, 'supabase', '.local-signing-keys.json');
  if (existsSync(file) && readFileSync(file, 'utf8') === next) return false;
  writeFileSync(file, next, { mode: 0o600 });
  return true;
}

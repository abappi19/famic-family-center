import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { SECRETS, TURN_HOST, TURN_SECRET } from './secrets.const.ts';

/** `NAME=value` lines; the value runs to the end of the line (a JWK has `=` in it). */
export function readEnvFile(file: string): Record<string, string> {
  const have: Record<string, string> = {};
  if (!existsSync(file)) return have;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const i = line.indexOf('=');
    if (i > 0) have[line.slice(0, i)] = line.slice(i + 1);
  }
  return have;
}

/** Only the owner can read it: it holds the center's private keys. */
export function writeEnvFile(file: string, values: Record<string, string>) {
  const body = Object.entries(values).map(([k, v]) => `${k}=${v}`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${body.join('\n')}\n`, { mode: 0o600 });
}

/**
 * The secrets for this run. A `keep` secret already known (its value in the state file, or only its
 * name in the project's secret list) is never made again, so a redeploy doesn't re-key the center.
 * A name with no value stays out of the result: the project keeps the copy it has.
 */
export function resolveSecrets(
  have: Record<string, string>,
  centerUrl: string,
): Record<string, string> {
  const values: Record<string, string> = {};
  for (const s of SECRETS) {
    if (!s.keep || !(s.name in have)) values[s.name] = s.make(centerUrl);
    else if (have[s.name]) values[s.name] = have[s.name];
  }
  return values;
}

/**
 * Records the call relay in the state file the deploy reads, or clears it (`relay` null). The deploy
 * sets whatever it finds there as function secrets, so calls use the relay or stay direct-only.
 */
export function saveRelay(file: string, relay: { host: string; secret: string } | null) {
  const have = readEnvFile(file);
  delete have[TURN_HOST];
  delete have[TURN_SECRET];
  if (relay) Object.assign(have, { [TURN_HOST]: relay.host, [TURN_SECRET]: relay.secret });
  if (Object.keys(have).length || existsSync(file)) writeEnvFile(file, have);
}

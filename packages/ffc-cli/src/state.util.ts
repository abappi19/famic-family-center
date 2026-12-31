import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { FCM_SECRET, SECRETS } from './secrets.const.ts';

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
  if (have[FCM_SECRET]) values[FCM_SECRET] = have[FCM_SECRET];
  return values;
}

/** The service account file, checked and reduced to one line for the env file. */
export function readServiceAccount(file: string): string {
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    throw new Error('--fcm-service-account must be a readable Firebase service account JSON file.');
  }
  if (!parsed.client_email || !parsed.private_key || !parsed.project_id)
    throw new Error(
      '--fcm-service-account needs client_email, private_key and project_id (a Firebase service account key).',
    );
  return JSON.stringify(parsed);
}

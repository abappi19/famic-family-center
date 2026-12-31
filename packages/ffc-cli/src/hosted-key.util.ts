import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const PREFIX = 'go-keyring-base64:';

/**
 * The owner's Supabase access token: `SUPABASE_ACCESS_TOKEN`, else what `supabase login` saved (a
 * file on Linux, the keychain on macOS). Read only, and only sent to api.supabase.com.
 */
export function accessToken(): string | null {
  if (process.env.SUPABASE_ACCESS_TOKEN) return process.env.SUPABASE_ACCESS_TOKEN;
  const file = join(homedir(), '.supabase', 'access-token');
  if (existsSync(file)) return readFileSync(file, 'utf8').trim() || null;
  if (process.platform !== 'darwin') return null;
  // ponytail: the keychain entry name is the Supabase CLI's (go-keyring); not checked on every CLI version.
  const r = spawnSync('security', ['find-generic-password', '-s', 'Supabase CLI', '-w'], {
    encoding: 'utf8',
  });
  const raw = r.status === 0 ? r.stdout.trim() : '';
  if (!raw) return null;
  return raw.startsWith(PREFIX)
    ? Buffer.from(raw.slice(PREFIX.length), 'base64').toString('utf8')
    : raw;
}

type SigningKey = { public_jwk?: { x?: string; y?: string } };

/**
 * Makes sure the project's auth signing keys hold the center's realtime key, so Realtime trusts the
 * tokens the center signs. Matched on the public point, so a rerun finds it and imports nothing.
 * Returns what it did.
 */
export async function ensureRealtimeKey(
  ref: string,
  privateJwk: string,
  token: string,
): Promise<'present' | 'imported'> {
  const url = `https://api.supabase.com/v1/projects/${ref}/config/auth/signing-keys`;
  const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  const jwk = JSON.parse(privateJwk);
  const list = await fetch(url, { headers });
  if (!list.ok)
    throw new Error(`Reading the signing keys failed: ${list.status} ${await list.text()}`);
  const body = (await list.json()) as SigningKey[] | { keys?: SigningKey[] };
  const keys = Array.isArray(body) ? body : (body.keys ?? []);
  if (keys.some((k) => k.public_jwk?.x === jwk.x && k.public_jwk?.y === jwk.y)) return 'present';
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({ algorithm: 'ES256', status: 'in_use', private_jwk: jwk }),
  });
  if (!res.ok)
    throw new Error(`Importing the realtime key failed: ${res.status} ${await res.text()}`);
  return 'imported';
}

/**
 * Turns Supabase Auth sign-ups off on the project. Famic has its own accounts, and the anon key is
 * public (in the descriptor), so leaving them on hands anyone an `authenticated` session.
 */
export async function disableAuthSignup(ref: string, token: string) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/config/auth`, {
    method: 'PATCH',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ disable_signup: true }),
  });
  if (!res.ok)
    throw new Error(`Turning off Supabase Auth sign-ups failed: ${res.status} ${await res.text()}`);
}

/** The project's region (`us-east-2`), where its database runs. */
export async function projectRegion(ref: string, token: string): Promise<string> {
  const res = await fetch(`https://api.supabase.com/v1/projects/${ref}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!res.ok)
    throw new Error(`Reading the project's region failed: ${res.status} ${await res.text()}`);
  return ((await res.json()) as { region: string }).region;
}

/**
 * Turns off "Allow public access" in the project's Realtime settings (the API calls it
 * `private_only`), so only signed-in channels work. Returns 'present' when it already was off and
 * 'set' when this call turned it off. Throws when the API refuses, so the caller can fall back to
 * the dashboard.
 */
export async function ensureRealtimePrivate(
  ref: string,
  token: string,
): Promise<'present' | 'set'> {
  const url = `https://api.supabase.com/v1/projects/${ref}/config/realtime`;
  const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  const got = await fetch(url, { headers });
  if (!got.ok)
    throw new Error(`Reading the Realtime settings failed: ${got.status} ${await got.text()}`);
  if (((await got.json()) as { private_only?: boolean | null }).private_only === true)
    return 'present';
  const res = await fetch(url, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ private_only: true }),
  });
  if (!res.ok)
    throw new Error(`Turning off Realtime public access failed: ${res.status} ${await res.text()}`);
  return 'set';
}

type Pooler = { database_type?: string; db_user: string; db_host: string; db_name: string };

/**
 * The project's transaction pooler (port 6543) as a connection URL, for the functions'
 * `DATABASE_URL`: many short-lived function instances share its connections instead of each
 * opening its own to the database.
 */
export async function poolerUrl(ref: string, password: string, token: string): Promise<string> {
  const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/config/database/pooler`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!res.ok)
    throw new Error(`Reading the project's pooler failed: ${res.status} ${await res.text()}`);
  const list = (await res.json()) as Pooler[];
  const pooler = list.find((p) => p.database_type === 'PRIMARY') ?? list[0];
  if (!pooler) throw new Error('The project has no connection pooler.');
  const user = encodeURIComponent(pooler.db_user);
  return `postgresql://${user}:${encodeURIComponent(password)}@${pooler.db_host}:6543/${pooler.db_name}`;
}

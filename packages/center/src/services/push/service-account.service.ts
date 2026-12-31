import { readFileSync } from 'node:fs';

import { env as centerEnv } from '../../config/env.service';

export type ServiceAccount = {
  client_email: string;
  private_key: string;
  project_id: string;
  token_uri?: string;
};

export const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
export const DEFAULT_TOKEN_URI = 'https://oauth2.googleapis.com/token';
/** Refresh a minute early, so a token never expires between being checked and being used. */
export const EARLY_MS = 60_000;

/**
 * The service account from a file, else from a JSON string, else null (push off).
 *
 * Empty input and a missing file are quiet, since an unconfigured server is a normal setup. A
 * malformed one says so, but never prints what it read: it holds a private key.
 */
export function loadServiceAccount(
  env: Record<string, string | undefined> = {
    FIREBASE_SERVICE_ACCOUNT_FILE: centerEnv.firebaseServiceAccountFile,
    FIREBASE_SERVICE_ACCOUNT: centerEnv.firebaseServiceAccount,
  },
  readFile: (path: string) => string = (path) => readFileSync(path, 'utf8'),
): ServiceAccount | null {
  let raw = '';
  if (env.FIREBASE_SERVICE_ACCOUNT_FILE) {
    try {
      raw = readFile(env.FIREBASE_SERVICE_ACCOUNT_FILE);
    } catch {
      console.warn('Push is off: the Firebase service account file could not be read.');
    }
  }
  if (!raw.trim()) raw = env.FIREBASE_SERVICE_ACCOUNT ?? '';
  if (!raw.trim()) return null;

  try {
    const parsed = JSON.parse(raw) as Partial<ServiceAccount>;
    if (parsed.client_email && parsed.private_key && parsed.project_id)
      return parsed as ServiceAccount;
  } catch {
    // Falls through to the same message as a valid file with fields missing.
  }
  console.error(
    'Push is off: the Firebase service account is not valid JSON with client_email, private_key and project_id.',
  );
  return null;
}

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
const text = (value: unknown) => base64url(new TextEncoder().encode(JSON.stringify(value)));

/** The PEM's PKCS#8 body as bytes. */
const pemBytes = (pem: string) =>
  Uint8Array.from(atob(pem.replace(/-----[A-Z ]+-----|\s/g, '')), (c) => c.charCodeAt(0));

/**
 * The OAuth2 assertion, RS256. Signed with WebCrypto (`crypto.subtle`), not node's `createSign`:
 * the Deno Edge runtime handles `createSign` differently, and `subtle` runs the same everywhere.
 */
export async function signJwt(account: ServiceAccount, nowMs: number) {
  const iat = Math.floor(nowMs / 1000);
  const unsigned = `${text({ alg: 'RS256', typ: 'JWT' })}.${text({
    iss: account.client_email,
    scope: SCOPE,
    aud: account.token_uri ?? DEFAULT_TOKEN_URI,
    iat,
    exp: iat + 3600,
  })}`;
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemBytes(account.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    key,
    new TextEncoder().encode(unsigned),
  );
  return `${unsigned}.${base64url(new Uint8Array(signature))}`;
}

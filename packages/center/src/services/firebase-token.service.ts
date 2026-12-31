import type { JsonWebKey } from 'node:crypto';
import { status } from '../utils/http-error.util';

export const FIREBASE_PROJECT_ID = 'famic-app';
const ISSUER = `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`;
export const FIREBASE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
/** Leeway for the phone's clock against ours. */
const SKEW_S = 60;

let cached: { keys: Map<string, CryptoKey>; expiresAt: number; fetchedAt: number } | null = null;

/** An unknown `kid` refetches Google's keys at most this often, so made-up ones can't flood it. */
const REFETCH_MS = 60_000;

/** Google's signing keys for Firebase ID tokens, kept for as long as its Cache-Control says. */
async function signingKeys(kid: string): Promise<CryptoKey | undefined> {
  const now = Date.now();
  if (cached && cached.expiresAt > now) {
    if (cached.keys.has(kid)) return cached.keys.get(kid);
    if (now - cached.fetchedAt < REFETCH_MS) return undefined;
  }
  const response = await fetch(FIREBASE_JWKS_URL, { signal: AbortSignal.timeout(5000) }).catch(
    () => null,
  );
  if (!response?.ok) throw status(503, { error: 'Could not check the code. Try again.' });
  const { keys } = (await response.json()) as { keys: (JsonWebKey & { kid: string })[] };
  const maxAge = Number(/max-age=(\d+)/.exec(response.headers.get('cache-control') ?? '')?.[1]);
  const imported = await Promise.all(
    keys.map(
      async (jwk) =>
        [
          jwk.kid,
          await crypto.subtle.importKey(
            'jwk',
            jwk,
            { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
            false,
            ['verify'],
          ),
        ] as const,
    ),
  );
  cached = { keys: new Map(imported), expiresAt: now + (maxAge || 3600) * 1000, fetchedAt: now };
  return cached.keys.get(kid);
}

export function clearFirebaseKeyCache() {
  cached = null;
}

const invalid = () => status(401, { error: 'That verification did not check out. Try again.' });

const decode = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));

/**
 * Checks a Firebase Auth ID token the way Firebase documents for servers without its admin SDK:
 * an RS256 signature by one of Google's current keys, this project as audience and issuer, not
 * expired, and a phone number that the sign-in proved. Returns that number (E.164).
 */
export async function verifyPhoneToken(token: string, now = Date.now()): Promise<string> {
  const parts = token.split('.');
  if (parts.length !== 3) throw invalid();
  const [headerPart, payloadPart, signaturePart] = parts as [string, string, string];

  let header: { alg?: string; kid?: string };
  let claims: {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    phone_number?: string;
  };
  try {
    header = decode(headerPart);
    claims = decode(payloadPart);
  } catch {
    throw invalid();
  }
  if (header.alg !== 'RS256' || !header.kid) throw invalid();

  const key = await signingKeys(header.kid);
  if (!key) throw invalid();
  const signed = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    key,
    Buffer.from(signaturePart, 'base64url'),
    new TextEncoder().encode(`${headerPart}.${payloadPart}`),
  );
  if (!signed) throw invalid();

  const nowS = now / 1000;
  if (claims.aud !== FIREBASE_PROJECT_ID || claims.iss !== ISSUER || !claims.sub) throw invalid();
  if (typeof claims.exp !== 'number' || claims.exp < nowS - SKEW_S) throw invalid();
  if (typeof claims.iat !== 'number' || claims.iat > nowS + SKEW_S) throw invalid();
  if (!claims.phone_number || !/^\+[1-9]\d{6,14}$/.test(claims.phone_number)) throw invalid();
  return claims.phone_number;
}

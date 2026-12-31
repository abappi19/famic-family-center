import { env } from '../config/env.service';
import { drivers } from '../drivers';
import { status } from '../utils/http-error.util';

import { jwksKey } from './jwks.service';

/**
 * famic's Web OAuth client ID, the `aud` of the app's Google ID tokens. Public, not a secret.
 * `GOOGLE_CLIENT_IDS` replaces it for a fork with its own client.
 */
export const GOOGLE_CLIENT_ID =
  '507300163467-70au93aqg160mvihnav2kvpqn5oul5bn.apps.googleusercontent.com';

export const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);
/** Leeway for the phone's clock against ours. */
const SKEW_S = 60;
/** A token older than this is refused, and a spent nonce is remembered this long. */
const MAX_AGE_S = 600;

/** The client IDs a token may be issued to; an empty list (`GOOGLE_CLIENT_IDS=,`) turns Google sign-in off. */
export const googleClientIds = () => env.googleClientIds ?? [GOOGLE_CLIENT_ID];

export type GoogleIdentity = { sub: string; email: string; name: string };

const invalid = () => status(401, { error: 'That Google sign-in did not check out. Try again.' });

const decode = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));

/**
 * Checks a Google ID token offline: an RS256 signature by one of Google's current keys, issued to
 * one of our client IDs by Google, fresh (at most 10 minutes old), with a verified email, and a
 * nonce `famic1.<centerId>.<random>` naming this center. Every center trusts the same client ID,
 * so the nonce is what stops one center replaying a token at another; it is spent here, once.
 */
export async function verifyGoogleToken(token: string, now = Date.now()): Promise<GoogleIdentity> {
  const audiences = googleClientIds();
  if (!audiences.length) throw status(403, { error: 'This center does not use Google sign-in' });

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
    email?: string;
    email_verified?: boolean;
    name?: string;
    nonce?: string;
  };
  try {
    header = decode(headerPart);
    claims = decode(payloadPart);
  } catch {
    throw invalid();
  }
  if (header.alg !== 'RS256' || !header.kid) throw invalid();

  const key = await jwksKey(GOOGLE_JWKS_URL, header.kid);
  if (!key) throw invalid();
  const signed = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    key,
    Buffer.from(signaturePart, 'base64url'),
    new TextEncoder().encode(`${headerPart}.${payloadPart}`),
  );
  if (!signed) throw invalid();

  const nowS = now / 1000;
  if (!audiences.includes(claims.aud ?? '') || !ISSUERS.has(claims.iss ?? '') || !claims.sub)
    throw invalid();
  if (typeof claims.exp !== 'number' || claims.exp < nowS - SKEW_S) throw invalid();
  if (typeof claims.iat !== 'number' || claims.iat > nowS + SKEW_S) throw invalid();
  if (claims.iat < nowS - MAX_AGE_S) throw invalid();
  if (claims.email_verified !== true || !claims.email) throw invalid();

  const centerId = drivers().keys.center()?.centerId;
  const nonce = claims.nonce ?? '';
  if (!centerId || !new RegExp(`^famic1\\.${centerId}\\.[\\w-]{16,128}$`).test(nonce))
    throw invalid();
  const [spent] = await drivers().kv.hit(
    [{ key: `google-nonce:${nonce}`, by: 1, windowMs: MAX_AGE_S * 1000 }],
    now,
  );
  if (spent!.count > 1) throw invalid();

  return { sub: claims.sub, email: claims.email.toLowerCase(), name: claims.name ?? '' };
}

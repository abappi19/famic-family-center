import { status } from '../utils/http-error.util';
import { jwksKey } from './jwks.service';

export const FIREBASE_PROJECT_ID = 'famic-app';
/**
 * famic's Web OAuth client ID in that project, the `aud` of the app's Google ID tokens. Empty until
 * the client exists: with no ID, Google sign-in is off and the descriptor lists none.
 * `GOOGLE_CLIENT_IDS` replaces it for a fork with its own client.
 */
export const GOOGLE_CLIENT_ID = '';
const ISSUER = `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`;
export const FIREBASE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
/** Leeway for the phone's clock against ours. */
const SKEW_S = 60;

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

  const key = await jwksKey(FIREBASE_JWKS_URL, header.kid);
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

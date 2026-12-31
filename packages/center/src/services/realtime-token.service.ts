import type { JsonWebKey } from 'node:crypto';

import type { RealtimeTokenResponse } from '@famic/shared';

import { drivers } from '../drivers';
import { status } from '../utils/http-error.util';

/**
 * An hour, the user's call: fewer token calls, but a signed-out or removed device can rejoin its
 * topics until its token runs out (it hears `signed-out` at once either way).
 */
export const REALTIME_TOKEN_TTL_MS = 60 * 60_000;

const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');

/**
 * An ES256 JWT for the center's realtime service (SUPABASE 3.3), signed with the center's own key:
 * `sub` is the user and `did` the device, which the topic policies check. 404 on a runtime without
 * a realtime key (the Bun server uses `/ws` instead).
 */
export async function mintRealtimeToken(
  userId: string,
  deviceId: string,
  now = Date.now(),
): Promise<RealtimeTokenResponse> {
  const jwk = drivers().keys.realtime();
  if (!jwk) throw status(404, { error: 'This center has no realtime service' });
  const expiresAt = now + REALTIME_TOKEN_TTL_MS;
  const header = { alg: 'ES256', typ: 'JWT', ...(jwk.kid ? { kid: jwk.kid } : {}) };
  const claims = {
    sub: userId,
    did: deviceId,
    role: 'authenticated',
    aud: 'authenticated',
    iat: Math.floor(now / 1000),
    exp: Math.floor(expiresAt / 1000),
  };
  const input = `${part(header)}.${part(claims)}`;
  // WebCrypto, not node:crypto: the Edge runtime's `sign` ignores `dsaEncoding` and returns DER,
  // which the realtime service rejects. ECDSA here is the raw r||s a JWT needs, on every runtime.
  const key = await crypto.subtle.importKey(
    'jwk',
    jwk as JsonWebKey,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    new TextEncoder().encode(input),
  );
  return { token: `${input}.${Buffer.from(signature).toString('base64url')}`, expiresAt };
}

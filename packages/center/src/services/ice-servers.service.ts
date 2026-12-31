import { createHmac } from 'node:crypto';

import type { IceServers } from '@famic/shared';

import { env } from '../config/env.service';

/**
 * How long a TURN login lasts. coturn checks it on every allocation refresh, so it has to outlive
 * the longest call, not just its setup.
 */
export const TURN_TTL_SECONDS = 12 * 3600;

/** Used when the center runs no TURN server (a Supabase project, a tunnel, Funnel). */
const PUBLIC_STUN = 'stun:stun.cloudflare.com:3478';

/**
 * coturn's time-limited login (`use-auth-secret`, the TURN REST API draft): the username is
 * `<unix expiry>:<user id>` and the password is base64(HMAC-SHA1(secret, username)).
 */
export function turnCredential(secret: string, userId: string, expiresAt: number) {
  const username = `${expiresAt}:${userId}`;
  return { username, credential: createHmac('sha1', secret).update(username).digest('base64') };
}

/** What a device configures its peer connection with before a call. */
export function iceServersFor(userId: string, now = Math.floor(Date.now() / 1000)): IceServers {
  const secret = env.turnSecret;
  if (!secret) return { iceServers: [{ urls: [PUBLIC_STUN] }], ttl: TURN_TTL_SECONDS };
  const host = env.turnHost ?? new URL(env.publicUrl).hostname;
  // ponytail: no turns: on 5349 yet. Reusing Caddy's certificate means following its renewals; add
  // it when a network that blocks UDP and plain TCP 3478 shows up.
  return {
    iceServers: [
      { urls: [`stun:${host}:3478`] },
      {
        urls: [`turn:${host}:3478?transport=udp`, `turn:${host}:3478?transport=tcp`],
        ...turnCredential(secret, userId, now + TURN_TTL_SECONDS),
      },
    ],
    ttl: TURN_TTL_SECONDS,
  };
}

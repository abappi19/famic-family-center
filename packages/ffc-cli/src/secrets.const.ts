import type { Reach } from './args.util.ts';
import { newCenterKey, newRealtimeJwk, newToken } from './keys.util.ts';

/**
 * Every function secret the deploy sets. Add a line here to add a secret.
 * `keep`: never rotated once set (the center's identity and the realtime key).
 */
export const SECRETS: { name: string; keep: boolean; make: (centerUrl: string) => string }[] = [
  { name: 'FAMIC_CENTER_KEY', keep: true, make: newCenterKey },
  { name: 'FAMIC_REALTIME_JWK', keep: true, make: newRealtimeJwk },
  { name: 'FAMIC_CRON_SECRET', keep: true, make: newToken },
  { name: 'FAMIC_SETUP_TOKEN', keep: false, make: newToken },
  { name: 'FAMIC_PUBLIC_URL', keep: false, make: (centerUrl) => centerUrl },
  // Production: no localhost origins in CORS.
  { name: 'NODE_ENV', keep: false, make: () => 'production' },
];

export const SETUP_TOKEN = 'FAMIC_SETUP_TOKEN';

/** coturn's shared secret on a server with Caddy; the center makes TURN logins from it. Kept. */
export const TURN_SECRET = 'FAMIC_TURN_SECRET';

/** Firebase service account JSON (one line), from `--fcm-service-account`; kept in the state file. */
export const FCM_SECRET = 'FCM_SERVICE_ACCOUNT';

/**
 * Which header the center reads the caller's address from (`clientIp` in `@famic/center`): what
 * Cloudflare sets for a Supabase project and a tunnel, the entry Caddy or Funnel vouches for in
 * `x-forwarded-for` on this machine, and the one the local stack's gateway appends.
 */
export const trustProxy = (target: 'hosted' | 'local' | Reach) =>
  target === 'hosted' || target === 'tunnel' ? 'cloudflare' : target === 'local' ? 'xff' : 'xff:2';

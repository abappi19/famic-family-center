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

/** Firebase service account JSON (one line), from `--fcm-service-account`; kept in the state file. */
export const FCM_SECRET = 'FCM_SERVICE_ACCOUNT';

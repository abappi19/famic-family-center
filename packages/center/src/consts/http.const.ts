/** 2 MB is a full fan-out of the largest envelopes with room to spare; more is not a message. */
export const MAX_JSON_BODY = 2 * 1024 * 1024;

/**
 * Sent on every response, errors included. The API only ever returns JSON over HTTPS behind the
 * Cloudflare tunnel, so it never needs to be framed, sniffed or embedded by anything.
 */
export const SECURITY_HEADERS: Record<string, string> = {
  'strict-transport-security': 'max-age=63072000; includeSubDomains; preload',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), interest-cohort=()',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
};

/** The Expo web dev server and other local origins, allowed outside production. */
export const LOCALHOST_ORIGIN = /^http:\/\/localhost(:\d+)?$/;

/** What the core's CORS allows a browser to send. */
export const CORS_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
export const CORS_HEADERS = [
  'authorization',
  'content-type',
  'x-famic-version',
  'x-famic-protocol',
  // Supabase runs the function in this region (the descriptor's `endpoints.region`).
  'x-region',
];

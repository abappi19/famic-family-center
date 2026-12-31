import type { JsonWebKey } from 'node:crypto';

import { status } from '../utils/http-error.util';

type KeySet = { keys: Map<string, CryptoKey>; expiresAt: number; fetchedAt: number };

/** Per JWKS URL. */
const cache = new Map<string, KeySet>();

/** An unknown `kid` refetches a key set at most this often, so made-up ones can't flood it. */
const REFETCH_MS = 60_000;

/** One RS256 signing key from a JWKS (Google's), kept for as long as its Cache-Control says. */
export async function jwksKey(url: string, kid: string): Promise<CryptoKey | undefined> {
  const now = Date.now();
  const cached = cache.get(url);
  if (cached && cached.expiresAt > now) {
    if (cached.keys.has(kid)) return cached.keys.get(kid);
    if (now - cached.fetchedAt < REFETCH_MS) return undefined;
  }
  const response = await fetch(url, { signal: AbortSignal.timeout(5000) }).catch(() => null);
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
  const fresh = {
    keys: new Map(imported),
    expiresAt: now + (maxAge || 3600) * 1000,
    fetchedAt: now,
  };
  cache.set(url, fresh);
  return fresh.keys.get(kid);
}

export function clearJwksCache() {
  cache.clear();
}

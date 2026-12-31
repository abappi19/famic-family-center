import { generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto';

/** Ed25519 center key: the raw 32-byte seed, base64url (what the center reads). */
export function newCenterKey(): string {
  const { d } = generateKeyPairSync('ed25519').privateKey.export({ format: 'jwk' });
  return d as string;
}

/** ES256 key the center signs realtime tokens with. Returned as a private JWK, one line. */
export function newRealtimeJwk(): string {
  const jwk = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({
    format: 'jwk',
  });
  return JSON.stringify({ ...jwk, kid: randomUUID(), alg: 'ES256', use: 'sig' });
}

export const newToken = () => randomBytes(24).toString('base64url');

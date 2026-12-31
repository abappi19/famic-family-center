import { createPrivateKey, createPublicKey, sign, type JsonWebKey } from 'node:crypto';

import { centerIdFromKey } from '@famic/crypto';

import { env } from '../../config/env.service';
import type { CenterKey, KeysDriver } from '../drivers.type';

/** DER header that turns a raw 32-byte Ed25519 seed into a PKCS#8 key node:crypto can load. */
const PKCS8_ED25519 = Buffer.from('302e020100300506032b657004220420', 'hex');

/** A center key from its seed (base64url). */
export function centerKeyFrom(seed: string): CenterKey {
  const raw = Buffer.from(seed, 'base64url');
  if (raw.length !== 32) throw new Error('FAMIC_CENTER_KEY must be a 32-byte seed, base64url');
  const key = createPrivateKey({
    key: Buffer.concat([PKCS8_ED25519, raw]),
    format: 'der',
    type: 'pkcs8',
  });
  const publicKey = createPublicKey(key).export({ format: 'der', type: 'spki' }).subarray(-32);
  return {
    centerId: centerIdFromKey(publicKey.toString('base64url')),
    publicKey: publicKey.toString('base64url'),
    sign: (data) => sign(null, Buffer.from(data), key).toString('base64url'),
  };
}

let cached: { seed: string; key: CenterKey } | null = null;

/** Keys from the environment (`FAMIC_CENTER_KEY`, `FAMIC_REALTIME_JWK`), set once per center. */
export const envKeys: KeysDriver = {
  center() {
    const seed = env.centerKey;
    if (!seed) return null;
    if (cached?.seed !== seed) cached = { seed, key: centerKeyFrom(seed) };
    return cached.key;
  },
  realtime() {
    const jwk = env.realtimeJwk;
    return jwk ? (JSON.parse(jwk) as JsonWebKey) : null;
  },
};

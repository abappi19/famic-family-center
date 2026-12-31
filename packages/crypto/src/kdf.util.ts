import { hkdf } from '@noble/hashes/hkdf.js';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';

import { utf8 } from './encoding.util';

export function deriveBytes(
  ikm: Uint8Array,
  salt: Uint8Array | undefined,
  info: string,
  length: number,
) {
  return hkdf(sha256, ikm, salt, utf8(info), length);
}

/** The symmetric-key ratchet step: a message key and the next chain key, from one chain key. */
export function chainStep(chainKey: Uint8Array): {
  messageKey: Uint8Array;
  nextChainKey: Uint8Array;
} {
  return {
    messageKey: hmac(sha256, chainKey, Uint8Array.of(1)),
    nextChainKey: hmac(sha256, chainKey, Uint8Array.of(2)),
  };
}

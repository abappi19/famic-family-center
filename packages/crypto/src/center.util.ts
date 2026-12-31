import { ed25519 } from '@noble/curves/ed25519.js';
import { sha256 } from '@noble/hashes/sha2.js';

import { fromBase64, utf8 } from './encoding.util';

const BASE32 = 'abcdefghijklmnopqrstuvwxyz234567';

const fromBase64Url = (text: string) => {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
  return fromBase64(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
};

/**
 * `c_` and the first 16 bytes of the key's SHA-256 in lowercase RFC 4648 base32, unpadded: the id a
 * center's Ed25519 public key (base64url) gives.
 */
export function centerIdFromKey(publicKey: string): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of sha256(fromBase64Url(publicKey)).subarray(0, 16)) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return `c_${out}`;
}

/**
 * The descriptor's id is its key's, and its signature holds over `signingInput` (pass
 * `descriptorSigningInput(descriptor)` from `@famic/shared`). False for anything malformed.
 */
export function verifyCenterDescriptor(
  descriptor: { centerId: string; publicKey: string; signature: string },
  signingInput: string,
): boolean {
  try {
    return (
      descriptor.centerId === centerIdFromKey(descriptor.publicKey) &&
      ed25519.verify(
        fromBase64Url(descriptor.signature),
        utf8(signingInput),
        fromBase64Url(descriptor.publicKey),
      )
    );
  } catch {
    return false;
  }
}

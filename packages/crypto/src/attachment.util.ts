import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { concatBytes, equalBytes, randomBytes } from '@noble/ciphers/utils.js';
import { sha256 } from '@noble/hashes/sha2.js';

import { fromBase64, toBase64 } from './encoding.util';

/** The server refuses bigger uploads; the client checks first so the user hears it before encrypting. */
export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;

/** 24-byte nonce plus 16-byte tag around the plaintext. */
export const ATTACHMENT_OVERHEAD = 40;

export type SealedAttachment = { ciphertext: Uint8Array; key: string; sha256: string };

export class AttachmentIntegrityError extends Error {
  constructor() {
    super('This file was changed or damaged on the way');
  }
}

/**
 * A fresh random key per file, so the key travels inside the E2E message and the server holds only
 * bytes it cannot open. The nonce is prepended. The hash covers the ciphertext, so a swapped blob
 * is refused before any decryption is tried.
 */
export function encryptAttachment(plaintext: Uint8Array): SealedAttachment {
  const key = randomBytes(32);
  const nonce = randomBytes(24);
  const ciphertext = concatBytes(nonce, xchacha20poly1305(key, nonce).encrypt(plaintext));
  return { ciphertext, key: toBase64(key), sha256: toBase64(sha256(ciphertext)) };
}

/** Throws `AttachmentIntegrityError` on a wrong hash, a wrong key or a changed byte. */
export function decryptAttachment(ciphertext: Uint8Array, key: string, hash: string): Uint8Array {
  if (!equalBytes(sha256(ciphertext), fromBase64(hash))) throw new AttachmentIntegrityError();
  try {
    return xchacha20poly1305(fromBase64(key), ciphertext.subarray(0, 24)).decrypt(
      ciphertext.subarray(24),
    );
  } catch {
    throw new AttachmentIntegrityError();
  }
}

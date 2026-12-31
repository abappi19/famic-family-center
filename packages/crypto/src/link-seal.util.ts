import { x25519 } from '@noble/curves/ed25519.js';
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { concatBytes, randomBytes } from '@noble/ciphers/utils.js';
import { sha256 } from '@noble/hashes/sha2.js';

import { fromBase64, fromUtf8, toBase64, utf8 } from './encoding.util';
import { deriveBytes } from './kdf.util';
import { dh, generateX25519 } from './keys.util';

const INFO = 'famic-link-seal';

/** Both public keys go into the KDF, so the key belongs to this pair and no other. */
const sealKey = (shared: Uint8Array, ephemeralKey: string, recipientKey: string) =>
  deriveBytes(shared, undefined, `${INFO}:${ephemeralKey}:${recipientKey}`, 32);

/**
 * Encrypts a short secret to an X25519 public key, sealed-box style: a one-off key pair on our
 * side, so only the holder of the recipient's secret key can open it. Used to hand a session token
 * to a device being linked without the server's responses or logs holding it in plaintext. The
 * request id is the associated data, so a box only opens for the request it was made for.
 */
export function sealTo(publicKey: string, plaintext: string, requestId: string): string {
  const ephemeral = generateX25519();
  const key = sealKey(dh(ephemeral.secretKey, publicKey), ephemeral.publicKey, publicKey);
  const nonce = randomBytes(24);
  const ciphertext = xchacha20poly1305(key, nonce, utf8(requestId)).encrypt(utf8(plaintext));
  return [ephemeral.publicKey, toBase64(nonce), toBase64(ciphertext)].join('.');
}

/** Throws if the box was not sealed to this key and request, or was changed on the way. */
export function openSealed(secretKey: string, sealed: string, requestId: string): string {
  const [ephemeralKey = '', nonce = '', ciphertext = ''] = sealed.split('.');
  const publicKey = toBase64(x25519.getPublicKey(fromBase64(secretKey)));
  const key = sealKey(dh(secretKey, ephemeralKey), ephemeralKey, publicKey);
  const box = xchacha20poly1305(key, fromBase64(nonce), utf8(requestId));
  return fromUtf8(box.decrypt(fromBase64(ciphertext)));
}

/**
 * Four digits both screens show, from the request id and the new device's public key. The person
 * approving checks they match the new device's screen, which a code relayed from elsewhere won't.
 */
export function linkMatchCode(requestId: string, publicKey: string): string {
  const digest = sha256(concatBytes(utf8(requestId), fromBase64(publicKey)));
  const value = new DataView(digest.buffer, digest.byteOffset).getUint32(0);
  return String(value % 10_000).padStart(4, '0');
}

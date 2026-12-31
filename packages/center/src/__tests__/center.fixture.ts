import { createPublicKey, verify } from 'node:crypto';

/** Checks an Ed25519 signature against a raw base64url public key. */
export function verifies(publicKey: string, data: string, signature: string) {
  const spki = Buffer.concat([
    Buffer.from('302a300506032b6570032100', 'hex'),
    Buffer.from(publicKey, 'base64url'),
  ]);
  const key = createPublicKey({ key: spki, format: 'der', type: 'spki' });
  return verify(null, Buffer.from(data), key, Buffer.from(signature, 'base64url'));
}

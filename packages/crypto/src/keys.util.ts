import { ed25519, x25519 } from '@noble/curves/ed25519.js';

import { fromBase64, toBase64 } from './encoding.util';

/** A key pair as base64 strings, so it can go straight into storage and JSON. */
export type KeyPair = { publicKey: string; secretKey: string };

/**
 * A device's long-term keys. The Ed25519 key signs the signed prekey and feeds the safety number;
 * the X25519 key takes part in every X3DH agreement. Neither leaves the device.
 */
export type IdentityKeys = {
  signing: KeyPair;
  identity: KeyPair;
  /** The X25519 identity key signed by the Ed25519 key, so nobody can pair their own with ours. */
  identitySignature: string;
};

export type SignedPrekey = { keyId: number; keyPair: KeyPair; signature: string };

export type OneTimePrekey = { keyId: number; keyPair: KeyPair };

/** What the server hands out for one device: public halves only. */
export type PrekeyBundle = {
  deviceId: string;
  signingKey: string;
  identityKey: string;
  identityKeySignature: string;
  signedPrekeyId: number;
  signedPrekey: string;
  signedPrekeySignature: string;
  oneTimePrekey: { keyId: number; publicKey: string } | null;
};

function pair(secretKey: Uint8Array, publicKey: Uint8Array): KeyPair {
  return { publicKey: toBase64(publicKey), secretKey: toBase64(secretKey) };
}

export function generateX25519(): KeyPair {
  const { secretKey, publicKey } = x25519.keygen();
  return pair(secretKey, publicKey);
}

export function generateIdentity(): IdentityKeys {
  const signing = ed25519.keygen();
  const identity = generateX25519();
  const signature = ed25519.sign(fromBase64(identity.publicKey), signing.secretKey);
  return {
    signing: pair(signing.secretKey, signing.publicKey),
    identity,
    identitySignature: toBase64(signature),
  };
}

function verify(signature: string, message: string, signingKey: string): boolean {
  try {
    return ed25519.verify(fromBase64(signature), fromBase64(message), fromBase64(signingKey));
  } catch {
    return false;
  }
}

/** The identity key really belongs to the signing key it is published with. */
export function verifyIdentityKey(keys: {
  signingKey: string;
  identityKey: string;
  identityKeySignature: string;
}) {
  return verify(keys.identityKeySignature, keys.identityKey, keys.signingKey);
}

export function generateSignedPrekey(identity: IdentityKeys, keyId: number): SignedPrekey {
  const keyPair = generateX25519();
  const signature = ed25519.sign(
    fromBase64(keyPair.publicKey),
    fromBase64(identity.signing.secretKey),
  );
  return { keyId, keyPair, signature: toBase64(signature) };
}

/** Ids continue from `firstKeyId` so a top-up never reuses an id the server still holds. */
export function generateOneTimePrekeys(firstKeyId: number, count: number): OneTimePrekey[] {
  return Array.from({ length: count }, (_, i) => ({
    keyId: firstKeyId + i,
    keyPair: generateX25519(),
  }));
}

export function verifySignedPrekey(
  bundle: Pick<PrekeyBundle, 'signedPrekey' | 'signedPrekeySignature' | 'signingKey'>,
): boolean {
  return verify(bundle.signedPrekeySignature, bundle.signedPrekey, bundle.signingKey);
}

/** Both signatures, checked before any X3DH: a bundle that fails either is a server lying. */
export function verifyBundle(bundle: PrekeyBundle): boolean {
  return verifyIdentityKey(bundle) && verifySignedPrekey(bundle);
}

export function dh(secretKey: string, publicKey: string): Uint8Array {
  return x25519.getSharedSecret(fromBase64(secretKey), fromBase64(publicKey));
}

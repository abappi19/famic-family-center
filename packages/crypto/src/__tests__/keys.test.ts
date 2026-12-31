import { describe, expect, it } from 'vitest';

import {
  generateIdentity,
  generateOneTimePrekeys,
  generateSignedPrekey,
  verifyBundle,
  verifySignedPrekey,
  type PrekeyBundle,
} from '../index';

function bundleFor() {
  const identity = generateIdentity();
  const signed = generateSignedPrekey(identity, 1);
  const bundle: PrekeyBundle = {
    deviceId: 'd1',
    signingKey: identity.signing.publicKey,
    identityKey: identity.identity.publicKey,
    identityKeySignature: identity.identitySignature,
    signedPrekeyId: signed.keyId,
    signedPrekey: signed.keyPair.publicKey,
    signedPrekeySignature: signed.signature,
    oneTimePrekey: null,
  };
  return bundle;
}

describe('keys', () => {
  it('generates base64 keys of the sizes the server accepts', () => {
    const identity = generateIdentity();
    expect(identity.identity.publicKey).toHaveLength(44);
    expect(identity.signing.publicKey).toHaveLength(44);
    expect(generateSignedPrekey(identity, 1).signature).toHaveLength(88);
  });

  it('numbers one-time prekeys from the given id', () => {
    const keys = generateOneTimePrekeys(10, 3);
    expect(keys.map((key) => key.keyId)).toEqual([10, 11, 12]);
    expect(new Set(keys.map((key) => key.keyPair.publicKey)).size).toBe(3);
  });

  it('verifies a signed prekey and rejects a tampered one', () => {
    const bundle = bundleFor();
    expect(verifySignedPrekey(bundle)).toBe(true);
    expect(verifySignedPrekey({ ...bundle, signedPrekey: bundleFor().signedPrekey })).toBe(false);
    expect(verifySignedPrekey({ ...bundle, signedPrekeySignature: 'AAAA' })).toBe(false);
  });

  it('rejects an identity key that the signing key did not sign', () => {
    const bundle = bundleFor();
    expect(verifyBundle(bundle)).toBe(true);
    // An attacker keeps the victim's signing key and signed prekey but swaps in their own X25519 key.
    expect(verifyBundle({ ...bundle, identityKey: bundleFor().identityKey })).toBe(false);
  });
});

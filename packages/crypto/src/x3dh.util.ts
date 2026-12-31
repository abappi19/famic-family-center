import { concatBytes } from '@noble/hashes/utils.js';

import { fromBase64 } from './encoding.util';
import { deriveBytes } from './kdf.util';
import {
  dh,
  generateX25519,
  verifyBundle,
  type IdentityKeys,
  type KeyPair,
  type PrekeyBundle,
} from './keys.util';

/** What the initiator sends with its first message, so the responder can run the same agreement. */
export type X3dhHeader = {
  signingKey: string;
  identityKey: string;
  ephemeralKey: string;
  signedPrekeyId: number;
  oneTimePrekeyId: number | null;
};

// 32 bytes of 0xFF before the DH outputs, as the X3DH specification asks for X25519.
const PREFIX = new Uint8Array(32).fill(0xff);

function sharedSecret(parts: Uint8Array[]): Uint8Array {
  return deriveBytes(concatBytes(PREFIX, ...parts), new Uint8Array(32), 'famic-x3dh', 32);
}

/** Both identities, signing and agreement keys, initiator first. Bound into every message's AEAD. */
export function associatedData(
  initiator: { signingKey: string; identityKey: string },
  responder: { signingKey: string; identityKey: string },
) {
  return concatBytes(
    fromBase64(initiator.signingKey),
    fromBase64(initiator.identityKey),
    fromBase64(responder.signingKey),
    fromBase64(responder.identityKey),
  );
}

export class InvalidBundleError extends Error {
  constructor() {
    super('The bundle’s signatures do not verify');
  }
}

export function x3dhInitiate(me: IdentityKeys, bundle: PrekeyBundle) {
  if (!verifyBundle(bundle)) throw new InvalidBundleError();

  const ephemeral = generateX25519();
  const parts = [
    dh(me.identity.secretKey, bundle.signedPrekey),
    dh(ephemeral.secretKey, bundle.identityKey),
    dh(ephemeral.secretKey, bundle.signedPrekey),
  ];
  // No one-time prekey left on the server: the agreement still works on the signed prekey alone,
  // with weaker protection for this first message only.
  if (bundle.oneTimePrekey) parts.push(dh(ephemeral.secretKey, bundle.oneTimePrekey.publicKey));

  const header: X3dhHeader = {
    signingKey: me.signing.publicKey,
    identityKey: me.identity.publicKey,
    ephemeralKey: ephemeral.publicKey,
    signedPrekeyId: bundle.signedPrekeyId,
    oneTimePrekeyId: bundle.oneTimePrekey?.keyId ?? null,
  };

  return {
    sharedSecret: sharedSecret(parts),
    header,
    ad: associatedData(
      { signingKey: me.signing.publicKey, identityKey: me.identity.publicKey },
      bundle,
    ),
  };
}

export function x3dhRespond(
  me: IdentityKeys,
  signedPrekey: KeyPair,
  oneTimePrekey: KeyPair | null,
  header: X3dhHeader,
) {
  const parts = [
    dh(signedPrekey.secretKey, header.identityKey),
    dh(me.identity.secretKey, header.ephemeralKey),
    dh(signedPrekey.secretKey, header.ephemeralKey),
  ];
  if (oneTimePrekey) parts.push(dh(oneTimePrekey.secretKey, header.ephemeralKey));

  return {
    sharedSecret: sharedSecret(parts),
    ad: associatedData(header, {
      signingKey: me.signing.publicKey,
      identityKey: me.identity.publicKey,
    }),
  };
}

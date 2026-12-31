import { fromBase64, fromUtf8, utf8 } from './encoding.util';
import type { IdentityKeys, KeyPair, PrekeyBundle } from './keys.util';
import type { DeviceKeys } from './safety-number.util';
import {
  DecryptError,
  initInitiator,
  initResponder,
  ratchetDecrypt,
  ratchetEncrypt,
  type RatchetHeader,
  type RatchetState,
} from './ratchet.util';
import { x3dhInitiate, x3dhRespond, type X3dhHeader } from './x3dh.util';

/** One pairwise session with one remote device. Stored as JSON beside the messages it decrypted. */
export type Session = {
  ratchet: RatchetState;
  /** Sent with every message until the other side replies, so it can start the session itself. */
  pendingX3dh: X3dhHeader | null;
  remoteSigningKey: string;
  remoteIdentityKey: string;
  /** The X3DH ephemeral key the session was built on. The same key again means the same session. */
  baseKey: string;
};

/** What travels inside an envelope's ciphertext field, as JSON. */
export type WireMessage = {
  v: 1;
  x3dh?: X3dhHeader;
  header: RatchetHeader;
  ciphertext: string;
};

export function startSession(me: IdentityKeys, bundle: PrekeyBundle): Session {
  const { sharedSecret, header, ad } = x3dhInitiate(me, bundle);
  return {
    ratchet: initInitiator(sharedSecret, bundle.signedPrekey, ad),
    pendingX3dh: header,
    remoteSigningKey: bundle.signingKey,
    remoteIdentityKey: bundle.identityKey,
    baseKey: header.ephemeralKey,
  };
}

export function encryptMessage(session: Session, plaintext: string) {
  const { state, header, ciphertext } = ratchetEncrypt(session.ratchet, utf8(plaintext));
  const wire: WireMessage = {
    v: 1,
    ...(session.pendingX3dh ? { x3dh: session.pendingX3dh } : {}),
    header,
    ciphertext,
  };
  return { session: { ...session, ratchet: state }, wire: JSON.stringify(wire) };
}

export function parseWire(text: string): WireMessage {
  let wire: WireMessage;
  try {
    wire = JSON.parse(text) as WireMessage;
  } catch {
    throw new DecryptError('Not a message this version understands');
  }
  if (wire?.v !== 1 || !validHeader(wire.header) || typeof wire.ciphertext !== 'string') {
    throw new DecryptError('Not a message this version understands');
  }
  return wire;
}

const count = (value: unknown) => Number.isSafeInteger(value) && (value as number) >= 0;

/** A malformed header fails here, as a `DecryptError`, rather than deep inside the ratchet. */
function validHeader(header: unknown): boolean {
  const h = header as Partial<RatchetHeader> | null;
  if (!h || typeof h.key !== 'string' || !count(h.n) || !count(h.previous)) return false;
  try {
    return fromBase64(h.key).length === 32;
  } catch {
    return false;
  }
}

/**
 * The receiving side of a first message. The caller looks up the signed and one-time prekeys the
 * header names, and deletes the one-time prekey's secret once the result is stored.
 */
export function acceptSession(
  me: IdentityKeys,
  prekeys: { signedPrekey: KeyPair; oneTimePrekey: KeyPair | null },
  wire: WireMessage,
) {
  if (!wire.x3dh) throw new DecryptError('This message does not start a session');
  const { sharedSecret, ad } = x3dhRespond(
    me,
    prekeys.signedPrekey,
    prekeys.oneTimePrekey,
    wire.x3dh,
  );
  const session: Session = {
    ratchet: initResponder(sharedSecret, prekeys.signedPrekey, ad),
    pendingX3dh: null,
    remoteSigningKey: wire.x3dh.signingKey,
    remoteIdentityKey: wire.x3dh.identityKey,
    baseKey: wire.x3dh.ephemeralKey,
  };
  return decryptMessage(session, wire);
}

export function decryptMessage(session: Session, wire: WireMessage) {
  const { state, plaintext } = ratchetDecrypt(session.ratchet, wire.header, wire.ciphertext);
  // Any reply proves the other side has the session, so the X3DH header is no longer needed.
  return {
    session: { ...session, ratchet: state, pendingX3dh: wire.x3dh ? session.pendingX3dh : null },
    plaintext: fromUtf8(plaintext),
  };
}

export type PrekeyLookup = (
  signedPrekeyId: number,
  oneTimePrekeyId: number | null,
) => { signedPrekey: KeyPair; oneTimePrekey: KeyPair | null } | null;

export class IdentityMismatchError extends DecryptError {
  constructor() {
    super('The message claims keys that do not belong to the device that sent it');
  }
}

/**
 * Everything a receiver needs for one incoming message. `sender` is the sending device's entry in
 * the server directory (the envelope names the device); a first message whose X3DH header claims
 * other keys is somebody else's session and is refused, as is a message on a session built with
 * other keys.
 *
 * The initiator repeats its X3DH header until it hears back, so a header whose base key matches
 * the stored session is that session, not a new one, and must not look for the one-time prekey
 * that was already used up. `started` says whether a new session was made, so the caller deletes
 * the one-time prekey's secret once the result is stored.
 */
export function decryptIncoming(
  me: IdentityKeys,
  sender: DeviceKeys,
  session: Session | null,
  wire: WireMessage,
  lookup: PrekeyLookup,
) {
  if (wire.x3dh && wire.x3dh.ephemeralKey !== session?.baseKey) {
    if (
      wire.x3dh.signingKey !== sender.signingKey ||
      wire.x3dh.identityKey !== sender.identityKey
    ) {
      throw new IdentityMismatchError();
    }
    const prekeys = lookup(wire.x3dh.signedPrekeyId, wire.x3dh.oneTimePrekeyId);
    if (!prekeys) throw new DecryptError('The prekey this message was sent to is gone');
    return { ...acceptSession(me, prekeys, wire), started: wire.x3dh };
  }
  if (!session) throw new DecryptError('No session with this device');
  if (
    session.remoteSigningKey !== sender.signingKey ||
    session.remoteIdentityKey !== sender.identityKey
  ) {
    throw new IdentityMismatchError();
  }
  return { ...decryptMessage(session, wire), started: null };
}

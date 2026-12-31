import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { concatBytes } from '@noble/hashes/utils.js';

import { fromBase64, toBase64, utf8 } from './encoding.util';
import { chainStep, deriveBytes } from './kdf.util';
import { dh, generateX25519, type KeyPair } from './keys.util';

/**
 * Double ratchet state, JSON-safe. Every function returns a new state and leaves the old one alone,
 * so a caller can write the decrypted message and the new state in one transaction, and a failed
 * decrypt changes nothing.
 */
export type RatchetState = {
  rootKey: string;
  sendingKeys: KeyPair;
  remoteKey: string | null;
  sendingChain: string | null;
  receivingChain: string | null;
  sent: number;
  received: number;
  previousSent: number;
  /** `${remoteKey}:${n}` -> message key, for messages that arrive out of order. */
  skipped: Record<string, string>;
  ad: string;
};

export type RatchetHeader = { key: string; previous: number; n: number };

/** How far ahead one message may claim to be. Bounds the work and storage an attacker can force. */
export const MAX_SKIP = 1000;
/** Skipped keys kept in total; the oldest go first. */
export const MAX_STORED_SKIPPED = 2000;

export class DecryptError extends Error {}

/** Seen before: a redelivered envelope, not a broken session. */
export class DuplicateMessageError extends DecryptError {
  constructor() {
    super('This message was already read');
  }
}

function rootStep(rootKey: string, dhOutput: Uint8Array) {
  const out = deriveBytes(dhOutput, fromBase64(rootKey), 'famic-ratchet', 64);
  return { rootKey: toBase64(out.slice(0, 32)), chainKey: toBase64(out.slice(32)) };
}

function seal(messageKey: Uint8Array, plaintext: Uint8Array, ad: Uint8Array) {
  // Each message key is used once, so the nonce can come from the key itself.
  const material = deriveBytes(messageKey, undefined, 'famic-message', 56);
  return xchacha20poly1305(material.slice(0, 32), material.slice(32), ad).encrypt(plaintext);
}

function open(messageKey: Uint8Array, ciphertext: Uint8Array, ad: Uint8Array) {
  const material = deriveBytes(messageKey, undefined, 'famic-message', 56);
  try {
    return xchacha20poly1305(material.slice(0, 32), material.slice(32), ad).decrypt(ciphertext);
  } catch {
    throw new DecryptError('The message could not be decrypted');
  }
}

function headerBytes(header: RatchetHeader, ad: string) {
  return concatBytes(fromBase64(ad), utf8(JSON.stringify([header.key, header.previous, header.n])));
}

/** The side that ran X3DH as initiator; the responder's signed prekey is the first remote key. */
export function initInitiator(
  sharedSecret: Uint8Array,
  remoteKey: string,
  ad: Uint8Array,
): RatchetState {
  const sendingKeys = generateX25519();
  const { rootKey, chainKey } = rootStep(
    toBase64(sharedSecret),
    dh(sendingKeys.secretKey, remoteKey),
  );
  return {
    rootKey,
    sendingKeys,
    remoteKey,
    sendingChain: chainKey,
    receivingChain: null,
    sent: 0,
    received: 0,
    previousSent: 0,
    skipped: {},
    ad: toBase64(ad),
  };
}

/** The responder starts with its signed prekey as its ratchet key, and cannot send first. */
export function initResponder(
  sharedSecret: Uint8Array,
  signedPrekey: KeyPair,
  ad: Uint8Array,
): RatchetState {
  return {
    rootKey: toBase64(sharedSecret),
    sendingKeys: signedPrekey,
    remoteKey: null,
    sendingChain: null,
    receivingChain: null,
    sent: 0,
    received: 0,
    previousSent: 0,
    skipped: {},
    ad: toBase64(ad),
  };
}

export function ratchetEncrypt(state: RatchetState, plaintext: Uint8Array) {
  if (!state.sendingChain) throw new Error('This session cannot send before it has received');

  const { messageKey, nextChainKey } = chainStep(fromBase64(state.sendingChain));
  const header: RatchetHeader = {
    key: state.sendingKeys.publicKey,
    previous: state.previousSent,
    n: state.sent,
  };
  const ciphertext = seal(messageKey, plaintext, headerBytes(header, state.ad));

  return {
    state: { ...state, sendingChain: toBase64(nextChainKey), sent: state.sent + 1 },
    header,
    ciphertext: toBase64(ciphertext),
  };
}

function skipTo(state: RatchetState, until: number): RatchetState {
  if (!state.receivingChain || !state.remoteKey) return state;
  if (until - state.received > MAX_SKIP) throw new DecryptError('Too many skipped messages');

  let chain = fromBase64(state.receivingChain);
  const skipped = { ...state.skipped };
  for (let n = state.received; n < until; n += 1) {
    const step = chainStep(chain);
    skipped[`${state.remoteKey}:${n}`] = toBase64(step.messageKey);
    chain = step.nextChainKey;
  }

  const keys = Object.keys(skipped);
  for (const key of keys.slice(0, Math.max(0, keys.length - MAX_STORED_SKIPPED)))
    delete skipped[key];

  return {
    ...state,
    receivingChain: toBase64(chain),
    received: Math.max(state.received, until),
    skipped,
  };
}

function turn(state: RatchetState, remoteKey: string): RatchetState {
  const received = rootStep(state.rootKey, dh(state.sendingKeys.secretKey, remoteKey));
  const sendingKeys = generateX25519();
  const sending = rootStep(received.rootKey, dh(sendingKeys.secretKey, remoteKey));
  return {
    ...state,
    previousSent: state.sent,
    sent: 0,
    received: 0,
    remoteKey,
    receivingChain: received.chainKey,
    sendingKeys,
    rootKey: sending.rootKey,
    sendingChain: sending.chainKey,
  };
}

export function ratchetDecrypt(state: RatchetState, header: RatchetHeader, ciphertext: string) {
  const ad = headerBytes(header, state.ad);
  const body = fromBase64(ciphertext);

  const skippedId = `${header.key}:${header.n}`;
  const stored = state.skipped[skippedId];
  if (stored) {
    const plaintext = open(fromBase64(stored), body, ad);
    const skipped = { ...state.skipped };
    delete skipped[skippedId];
    return { state: { ...state, skipped }, plaintext };
  }

  let next = state;
  if (header.key !== state.remoteKey) {
    next = turn(skipTo(next, header.previous), header.key);
  }
  if (header.n < next.received) throw new DuplicateMessageError();
  next = skipTo(next, header.n);

  const { messageKey, nextChainKey } = chainStep(fromBase64(next.receivingChain!));
  const plaintext = open(messageKey, body, ad);
  return {
    state: { ...next, receivingChain: toBase64(nextChainKey), received: next.received + 1 },
    plaintext,
  };
}

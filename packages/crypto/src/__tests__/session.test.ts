import { describe, expect, it } from 'vitest';

import {
  acceptSession,
  decryptIncoming,
  decryptMessage,
  DuplicateMessageError,
  encryptMessage,
  fromBase64,
  generateIdentity,
  generateOneTimePrekeys,
  generateSignedPrekey,
  IdentityMismatchError,
  InvalidBundleError,
  MAX_SKIP,
  parseWire,
  startSession,
  type PrekeyBundle,
  toBase64,
  type Session,
} from '../index';

function device(withOneTimePrekey = true) {
  const identity = generateIdentity();
  const signed = generateSignedPrekey(identity, 7);
  const [oneTime] = generateOneTimePrekeys(1, 1);
  const bundle: PrekeyBundle = {
    deviceId: 'bob-phone',
    signingKey: identity.signing.publicKey,
    identityKey: identity.identity.publicKey,
    identityKeySignature: identity.identitySignature,
    signedPrekeyId: signed.keyId,
    signedPrekey: signed.keyPair.publicKey,
    signedPrekeySignature: signed.signature,
    oneTimePrekey: withOneTimePrekey
      ? { keyId: oneTime!.keyId, publicKey: oneTime!.keyPair.publicKey }
      : null,
  };
  return { identity, signed, oneTime: oneTime!, bundle };
}

/** Alice starts, Bob accepts her first message. */
function pair(withOneTimePrekey = true) {
  const alice = generateIdentity();
  const bob = device(withOneTimePrekey);
  let aliceSession = startSession(alice, bob.bundle);
  const first = encryptMessage(aliceSession, 'hello bob');
  aliceSession = first.session;

  const wire = parseWire(first.wire);
  const accepted = acceptSession(
    bob.identity,
    {
      signedPrekey: bob.signed.keyPair,
      oneTimePrekey: wire.x3dh!.oneTimePrekeyId === null ? null : bob.oneTime.keyPair,
    },
    wire,
  );
  return { alice: aliceSession, bob: accepted.session, firstPlaintext: accepted.plaintext };
}

function send(from: Session, text: string) {
  const { session, wire } = encryptMessage(from, text);
  return { session, wire: parseWire(wire) };
}

describe('X3DH and double ratchet sessions', () => {
  it('agrees on a session with and without a one-time prekey', () => {
    expect(pair(true).firstPlaintext).toBe('hello bob');
    expect(pair(false).firstPlaintext).toBe('hello bob');
  });

  it('refuses a bundle whose signed prekey signature is wrong', () => {
    const bob = device();
    const other = device();
    expect(() =>
      startSession(generateIdentity(), { ...bob.bundle, signedPrekey: other.bundle.signedPrekey }),
    ).toThrow(InvalidBundleError);
  });

  it('carries a conversation both ways and drops the X3DH header after a reply', () => {
    let { alice, bob } = pair();
    const reply = send(bob, 'hi alice');
    bob = reply.session;
    const read = decryptMessage(alice, reply.wire);
    alice = read.session;
    expect(read.plaintext).toBe('hi alice');
    expect(alice.pendingX3dh).toBeNull();

    for (let i = 0; i < 5; i += 1) {
      const a = send(alice, `a${i}`);
      alice = a.session;
      expect(a.wire.x3dh).toBeUndefined();
      const b = decryptMessage(bob, a.wire);
      bob = b.session;
      expect(b.plaintext).toBe(`a${i}`);
    }
  });

  it('reads messages that arrive out of order, across a ratchet turn', () => {
    let { alice, bob } = pair();
    const m1 = send(alice, 'one');
    alice = m1.session;
    const m2 = send(alice, 'two');
    alice = m2.session;

    const r2 = decryptMessage(bob, m2.wire);
    bob = r2.session;
    expect(r2.plaintext).toBe('two');

    const reply = send(bob, 'turn');
    bob = reply.session;
    alice = decryptMessage(alice, reply.wire).session;
    const m3 = send(alice, 'three');
    alice = m3.session;
    bob = decryptMessage(bob, m3.wire).session;

    expect(decryptMessage(bob, m1.wire).plaintext).toBe('one');
  });

  it('rejects a replayed message', () => {
    let { alice, bob } = pair();
    const m = send(alice, 'once');
    bob = decryptMessage(bob, m.wire).session;
    expect(() => decryptMessage(bob, m.wire)).toThrow(DuplicateMessageError);
  });

  it('rejects a tampered ciphertext and leaves the session usable', () => {
    let { alice, bob } = pair();
    const m = send(alice, 'secret');
    alice = m.session;
    const bytes = fromBase64(m.wire.ciphertext);
    bytes[0] ^= 1;
    expect(() => decryptMessage(bob, { ...m.wire, ciphertext: toBase64(bytes) })).toThrow();
    expect(decryptMessage(bob, m.wire).plaintext).toBe('secret');
  });

  it('refuses a message that claims a gap larger than the skip limit', () => {
    const { alice, bob } = pair();
    const m = send(alice, 'far');
    expect(() =>
      decryptMessage(bob, { ...m.wire, header: { ...m.wire.header, n: MAX_SKIP + 5 } }),
    ).toThrow(/skipped/);
  });

  it('survives a JSON round trip of the session state', () => {
    let { alice, bob } = pair();
    bob = JSON.parse(JSON.stringify(bob));
    const m = send(alice, 'stored');
    alice = m.session;
    expect(decryptMessage(bob, m.wire).plaintext).toBe('stored');
  });

  it('reads a second message that still carries the X3DH header after the one-time prekey is gone', () => {
    const alice = generateIdentity();
    const bob = device();
    let aliceSession = startSession(alice, bob.bundle);
    const m1 = send(aliceSession, 'first');
    aliceSession = m1.session;
    const m2 = send(aliceSession, 'second');
    expect(m2.wire.x3dh).toBeDefined();

    let oneTimeLeft = true;
    const lookup = (_signed: number, oneTime: number | null) => {
      if (oneTime !== null && !oneTimeLeft) return null;
      return {
        signedPrekey: bob.signed.keyPair,
        oneTimePrekey: oneTime === null ? null : bob.oneTime.keyPair,
      };
    };

    const aliceKeys = {
      signingKey: alice.signing.publicKey,
      identityKey: alice.identity.publicKey,
    };
    const r1 = decryptIncoming(bob.identity, aliceKeys, null, m1.wire, lookup);
    expect(r1.started).not.toBeNull();
    oneTimeLeft = false;

    const r2 = decryptIncoming(bob.identity, aliceKeys, r1.session, m2.wire, lookup);
    expect(r2.plaintext).toBe('second');
    expect(r2.started).toBeNull();
  });

  it('refuses a bundle whose identity key signature is wrong', () => {
    const bob = device();
    const mallory = device();
    const swapped = { ...bob.bundle, identityKeySignature: mallory.bundle.identityKeySignature };
    expect(() => startSession(generateIdentity(), swapped)).toThrow(InvalidBundleError);
    const otherKey = { ...bob.bundle, identityKey: mallory.bundle.identityKey };
    expect(() => startSession(generateIdentity(), otherKey)).toThrow(InvalidBundleError);
  });

  it("refuses a first message whose header carries somebody else's identity key", () => {
    const alice = generateIdentity();
    const mallory = generateIdentity();
    const bob = device();
    const first = send(startSession(alice, bob.bundle), 'hello bob');
    const forged = {
      ...first.wire,
      x3dh: {
        ...first.wire.x3dh!,
        identityKey: mallory.identity.publicKey,
        signingKey: mallory.signing.publicKey,
      },
    };
    expect(() =>
      acceptSession(
        bob.identity,
        { signedPrekey: bob.signed.keyPair, oneTimePrekey: bob.oneTime.keyPair },
        forged,
      ),
    ).toThrow();
  });

  it("refuses a first message whose keys are not the sending device's", () => {
    const alice = generateIdentity();
    const mallory = generateIdentity();
    const bob = device();
    // Mallory builds a perfectly valid session with her own keys and sends it as if from Alice.
    const forged = send(startSession(mallory, bob.bundle), 'it is me, alice');
    const lookup = () => ({ signedPrekey: bob.signed.keyPair, oneTimePrekey: bob.oneTime.keyPair });
    const aliceKeys = {
      signingKey: alice.signing.publicKey,
      identityKey: alice.identity.publicKey,
    };

    expect(() => decryptIncoming(bob.identity, aliceKeys, null, forged.wire, lookup)).toThrow(
      IdentityMismatchError,
    );
  });
});

describe('parseWire', () => {
  const header = { key: toBase64(new Uint8Array(32)), previous: 0, n: 3 };
  const wire = (h: unknown) => JSON.stringify({ v: 1, header: h, ciphertext: 'x' });

  it('accepts a well-formed header and refuses malformed fields as a DecryptError', () => {
    expect(parseWire(wire(header)).header).toEqual(header);
    for (const bad of [
      { ...header, n: -1 },
      { ...header, previous: 1.5 },
      { ...header, n: '3' },
      { ...header, key: toBase64(new Uint8Array(16)) },
      { ...header, key: 42 },
      null,
    ]) {
      expect(() => parseWire(wire(bad))).toThrow(/understands/);
    }
  });
});

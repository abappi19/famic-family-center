import { ed25519 } from '@noble/curves/ed25519.js';
import { describe, expect, it } from 'vitest';

import { centerIdFromKey, verifyCenterDescriptor } from '../center.util';
import { toBase64, utf8 } from '../encoding.util';

const url = (bytes: Uint8Array) =>
  toBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

describe('center identity', () => {
  it('pins the id for a fixed key', () => {
    expect(centerIdFromKey('AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8')).toBe(
      'c_mmg42klgyqzwneiskrelxms3j4',
    );
  });

  it('accepts a signed descriptor and refuses a changed one, a wrong id or a bad signature', () => {
    const secret = ed25519.utils.randomSecretKey();
    const publicKey = url(ed25519.getPublicKey(secret));
    const input = '{"centerId":"x","name":"Rahman family"}';
    const signed = {
      centerId: centerIdFromKey(publicKey),
      publicKey,
      signature: url(ed25519.sign(utf8(input), secret)),
    };
    expect(verifyCenterDescriptor(signed, input)).toBe(true);
    expect(verifyCenterDescriptor(signed, input.replace('Rahman', 'Other'))).toBe(false);
    expect(verifyCenterDescriptor({ ...signed, centerId: 'c_other' }, input)).toBe(false);
    expect(verifyCenterDescriptor({ ...signed, signature: '' }, input)).toBe(false);
    expect(verifyCenterDescriptor({ ...signed, publicKey: '%%' }, input)).toBe(false);
  });
});

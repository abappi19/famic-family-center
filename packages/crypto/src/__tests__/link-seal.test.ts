import { describe, expect, it } from 'vitest';

import { fromBase64, generateX25519, linkMatchCode, openSealed, sealTo, toBase64 } from '../index';

const flipLastByte = (base64: string) => {
  const bytes = fromBase64(base64);
  bytes[bytes.length - 1]! ^= 1;
  return toBase64(bytes);
};

describe('link seal', () => {
  const recipient = generateX25519();
  const sealed = sealTo(recipient.publicKey, 'token-123', 'req-1');
  const [epk = '', nonce = '', ciphertext = ''] = sealed.split('.');

  it('opens only with the recipient key and the same request id', () => {
    expect(sealed).not.toContain('token-123');
    expect(openSealed(recipient.secretKey, sealed, 'req-1')).toBe('token-123');
    expect(() => openSealed(generateX25519().secretKey, sealed, 'req-1')).toThrow();
    expect(() => openSealed(recipient.secretKey, sealed, 'req-2')).toThrow();
  });

  it('refuses a changed ciphertext, ephemeral key or malformed box', () => {
    const open = (box: string) => () => openSealed(recipient.secretKey, box, 'req-1');
    expect(open([epk, nonce, flipLastByte(ciphertext)].join('.'))).toThrow();
    expect(open([generateX25519().publicKey, nonce, ciphertext].join('.'))).toThrow();
    expect(open('not-a-box')).toThrow();
    expect(open('')).toThrow();
  });

  it('refuses a low-order recipient key', () => {
    expect(() => sealTo(toBase64(new Uint8Array(32)), 'token', 'req-1')).toThrow();
  });

  it('gives both screens the same four digits, different per key', () => {
    const code = linkMatchCode('req-1', recipient.publicKey);
    expect(code).toMatch(/^\d{4}$/);
    expect(linkMatchCode('req-1', recipient.publicKey)).toBe(code);
    const others = Array.from({ length: 5 }, () =>
      linkMatchCode('req-1', generateX25519().publicKey),
    );
    expect(others.some((other) => other !== code)).toBe(true);
  });
});

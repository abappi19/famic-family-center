import { describe, expect, it } from 'vitest';

import {
  AttachmentIntegrityError,
  decryptAttachment,
  encodePayload,
  encryptAttachment,
  InvalidPayloadError,
  MAX_ATTACHMENT_BYTES,
  parsePayload,
  type ChatPayload,
} from '../index';

const file = new Uint8Array(100_000).map((_, i) => i % 251);

describe('attachments', () => {
  it('round-trips with the key and hash it was sealed with', () => {
    const sealed = encryptAttachment(file);
    expect(sealed.ciphertext.length).toBe(file.length + 40);
    expect(decryptAttachment(sealed.ciphertext, sealed.key, sealed.sha256)).toEqual(file);
  });

  it('uses a fresh key every time', () => {
    expect(encryptAttachment(file).key).not.toBe(encryptAttachment(file).key);
  });

  it('refuses a wrong key, a tampered byte and a wrong hash', () => {
    const sealed = encryptAttachment(file);
    const other = encryptAttachment(file);
    expect(() => decryptAttachment(sealed.ciphertext, other.key, sealed.sha256)).toThrow(
      AttachmentIntegrityError,
    );
    const tampered = sealed.ciphertext.slice();
    tampered[100]! ^= 1;
    expect(() => decryptAttachment(tampered, sealed.key, sealed.sha256)).toThrow(
      AttachmentIntegrityError,
    );
    // Even with a matching hash, a changed byte fails the tag.
    const resealed = encryptAttachment(file);
    expect(() => decryptAttachment(tampered, sealed.key, resealed.sha256)).toThrow(
      AttachmentIntegrityError,
    );
  });

  const ref = {
    id: '6f1c0d2e-0000-4000-8000-000000000001',
    key: 'a'.repeat(44),
    sha256: 'b'.repeat(44),
    size: 1234,
    mime: 'image/jpeg',
    name: 'photo.jpg',
    media: 'image' as const,
    width: 800,
    height: 600,
    thumbhash: 'abc',
  };
  const base = { id: '01JH8Z3Q4R000ABCDEF', conversationId: 'family:f1', sentAt: 1 };

  it('parses an attachment payload and refuses a bad ref', () => {
    const payload: ChatPayload = { ...base, kind: 'attachment', attachment: ref };
    expect(parsePayload(encodePayload(payload))).toEqual(payload);
    const bad = [
      { ...ref, media: 'hologram' },
      { ...ref, durationMs: null },
      { ...ref, durationMs: -1 },
      { ...ref, size: MAX_ATTACHMENT_BYTES + 1 },
      { ...ref, size: 0 },
      { ...ref, key: '' },
      { ...ref, width: -1 },
      { ...ref, id: '../envelopes' },
      undefined,
    ];
    for (const attachment of bad)
      expect(() =>
        parsePayload(JSON.stringify({ ...base, kind: 'attachment', attachment })),
      ).toThrow(InvalidPayloadError);
  });
});

import { argon2idAsync } from '@noble/hashes/argon2.js';
import { describe, expect, it, vi } from 'vitest';

import { deriveBytes } from '../kdf.util';
import {
  addRecoveryKey,
  BACKUP_KDF,
  type BackupKey,
  deriveBackupKey,
  isPasswordBackup,
  newBackupKey,
  NotPasswordBackupError,
  openBackup,
  openBackupWithKey,
  parseRecoveryKey,
  readBackupHeader,
  sealBackup,
  utf8,
  toBase64,
  UnsupportedBackupError,
  WrongPasswordError,
} from '../index';

// The floor is also the minimum a header may ask for, so tests use it (about 0.25 s a derivation).
const FAST = BACKUP_KDF;
const text = (data: Uint8Array) => new TextDecoder().decode(data);

/** The key older builds stored: the password-derived key itself, with no wrap. */
async function v1Key(password: string): Promise<BackupKey> {
  const salt = new Uint8Array(16).fill(7);
  const master = await argon2idAsync(utf8(password), salt, { ...FAST, dkLen: 32 });
  return {
    ...FAST,
    salt: toBase64(salt),
    key: toBase64(deriveBytes(master, undefined, 'famic-backup-key', 32)),
    verifier: toBase64(deriveBytes(master, undefined, 'famic-backup-verifier', 32)),
  };
}

// Each test runs several argon2id derivations, which a CI runner takes longer than 5 s to do.
vi.setConfig({ testTimeout: 30_000 });

describe('backup', () => {
  it('seals and opens a version 3 backup with a random key and no password', () => {
    const key = newBackupKey();
    expect(Object.keys(key)).toEqual(['key']);
    const file = sealBackup(key, utf8('history'));
    expect(file).not.toContain('history');
    expect(readBackupHeader(file)).toMatchObject({ v: 3 });
    expect(isPasswordBackup(file)).toBe(false);
    expect(text(openBackupWithKey(key, file))).toBe('history');
    expect(() => openBackupWithKey(newBackupKey(), file)).toThrow(WrongPasswordError);
  });

  it('does not ask a password for a version 3 backup', async () => {
    const file = sealBackup(newBackupKey(), utf8('x'));
    await expect(openBackup('pw', file)).rejects.toThrow(NotPasswordBackupError);
  });

  it('a password backup still restores, and its data seals again as version 3', async () => {
    const old = sealBackup(await deriveBackupKey('pw', FAST), utf8('old'));
    expect(isPasswordBackup(old)).toBe(true);
    const opened = await openBackup('pw', old);
    const next = sealBackup(newBackupKey(), opened.data);
    expect(readBackupHeader(next).v).toBe(3);
  });

  it('opens with the right password and fails clearly with the wrong one', async () => {
    const key = await deriveBackupKey('family secret', FAST);
    const file = sealBackup(key, utf8('{"messages":[]}'));
    expect(file).not.toContain('messages');

    const opened = await openBackup('family secret', file);
    expect(new TextDecoder().decode(opened.data)).toBe('{"messages":[]}');
    await expect(openBackup('wrong', file)).rejects.toThrow(WrongPasswordError);
  });

  it('uses a fresh nonce for each backup under the same key', async () => {
    const key = await deriveBackupKey('pw', FAST);
    const a = readBackupHeader(sealBackup(key, utf8('x')));
    const b = readBackupHeader(sealBackup(key, utf8('x')));
    expect(a.nonce).not.toBe(b.nonce);
    expect(a.v === 2 && a.salt).toBe(b.v === 2 && b.salt);
  });

  it('records the KDF parameters and rejects a tampered header', async () => {
    const key = await deriveBackupKey('pw', FAST);
    const file = sealBackup(key, utf8('x'));
    expect(readBackupHeader(file)).toMatchObject({ v: 2, kdf: 'argon2id', ...FAST });

    const parsed = JSON.parse(file);
    const tampered = JSON.stringify({
      ...parsed,
      header: parsed.header.replace('"v":2', '"v":2 '),
    });
    expect(() => openBackupWithKey(key, tampered)).toThrow(WrongPasswordError);
  });

  it('refuses a backup from a newer format', async () => {
    const key = await deriveBackupKey('pw', FAST);
    const parsed = JSON.parse(sealBackup(key, utf8('x')));
    const newer = JSON.stringify({ ...parsed, header: parsed.header.replace('"v":2', '"v":4') });
    await expect(openBackup('pw', newer)).rejects.toThrow(UnsupportedBackupError);
  });

  it('derives with the OWASP floor by default', async () => {
    const key = await deriveBackupKey('pw');
    expect(key).toMatchObject({ m: 19456, t: 2, p: 1 });
  });

  it('opens with the recovery key as well as the password', async () => {
    const { recoveryKey, key } = await addRecoveryKey('pw', FAST);
    expect(recoveryKey).toMatch(/^([0-9A-Z]{4}-){7}[0-9A-Z]{4}$/);
    const file = sealBackup(key, utf8('history'));

    expect(text((await openBackup(recoveryKey, file)).data)).toBe('history');
    expect(
      text((await openBackup(recoveryKey.toLowerCase().replaceAll('-', ' '), file)).data),
    ).toBe('history');
    expect(text((await openBackup('pw', file)).data)).toBe('history');

    const other = (await addRecoveryKey('pw', FAST)).recoveryKey;
    await expect(openBackup(other, file)).rejects.toThrow(WrongPasswordError);
  });

  it('a new password or recovery key makes a new backup key, so old secrets open only old copies', async () => {
    const first = await addRecoveryKey('old', FAST);
    const oldFile = sealBackup(first.key, utf8('old'));

    const changed = await deriveBackupKey('new', FAST);
    expect(changed.key).not.toBe(first.key);
    expect(changed.recovery).toBeUndefined();
    const newFile = sealBackup(changed, utf8('new'));
    expect(text((await openBackup('new', newFile)).data)).toBe('new');
    await expect(openBackup('old', newFile)).rejects.toThrow(WrongPasswordError);
    await expect(openBackup(first.recoveryKey, newFile)).rejects.toThrow(WrongPasswordError);
    expect(text((await openBackup('old', oldFile)).data)).toBe('old');

    const second = await addRecoveryKey('new', FAST);
    expect(second.key.key).not.toBe(changed.key);
    await expect(openBackup(first.recoveryKey, sealBackup(second.key, utf8('x')))).rejects.toThrow(
      WrongPasswordError,
    );
  });

  it('refuses KDF settings outside the limits before deriving', async () => {
    const parsed = JSON.parse(sealBackup(await deriveBackupKey('pw', FAST), utf8('x')));
    for (const [from, to] of [
      ['"m":19456', '"m":64'],
      ['"m":19456', '"m":4000000'],
      ['"t":2', '"t":1'],
      ['"t":2', '"t":1000'],
      ['"p":1', '"p":64'],
    ]) {
      const file = JSON.stringify({ ...parsed, header: parsed.header.replace(from, to) });
      await expect(openBackup('pw', file)).rejects.toThrow(UnsupportedBackupError);
    }
  });

  it('a restore with the recovery key keeps backing up under the same password', async () => {
    const { recoveryKey, key } = await addRecoveryKey('pw', FAST);
    const restored = await openBackup(recoveryKey, sealBackup(key, utf8('a')));
    const next = sealBackup(restored.key, utf8('b'));
    expect(text((await openBackup('pw', next)).data)).toBe('b');
    expect(text((await openBackup(recoveryKey, next)).data)).toBe('b');
  });

  it('still opens a version 1 backup, and keeps writing version 1 with its key', async () => {
    const old = await v1Key('pw');
    const file = sealBackup(old, utf8('old'));
    expect(readBackupHeader(file).v).toBe(1);

    const opened = await openBackup('pw', file);
    expect(text(opened.data)).toBe('old');
    expect(readBackupHeader(sealBackup(opened.key, utf8('y'))).v).toBe(1);
  });

  it('reads only well-formed recovery keys', () => {
    expect(parseRecoveryKey('not a key')).toBeNull();
    expect(parseRecoveryKey('0'.repeat(32))).toHaveLength(20);
    expect(parseRecoveryKey('o'.repeat(32))).toEqual(parseRecoveryKey('0'.repeat(32)));
  });
});

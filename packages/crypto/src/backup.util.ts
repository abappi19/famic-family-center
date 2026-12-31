import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { argon2idAsync } from '@noble/hashes/argon2.js';
import { equalBytes, randomBytes } from '@noble/ciphers/utils.js';

import { fromBase64, toBase64, utf8 } from './encoding.util';
import { deriveBytes } from './kdf.util';

/** OWASP's floor for argon2id. The header carries the values so they can rise later. */
export const BACKUP_KDF = { m: 19456, t: 2, p: 1 } as const;

/**
 * What a backup header may ask for. Below the floor would make guessing cheap; above the ceiling a
 * crafted file could make the phone run out of memory or spin for minutes.
 */
export const BACKUP_KDF_LIMITS = {
  m: [BACKUP_KDF.m, 262_144],
  t: [BACKUP_KDF.t, 10],
  p: [BACKUP_KDF.p, 4],
} as const;

export type KdfParams = { m: number; t: number; p: number };

/** A key sealed under another key: how the backup key sits under the password and the recovery key. */
export type Wrap = { nonce: string; key: string };

/** The password parts of a key from before version 3. */
type PasswordFields = KdfParams & { salt: string; verifier: string; wrap?: Wrap; recovery?: Wrap };

/**
 * Version 3 (only `key`): a random key from `newBackupKey`, kept on the Famic server for the
 * account, with no password. Versions 1 and 2 came from a password and carry its salt and verifier:
 * in version 2 (`wrap` present) `key` is random and sealed in `wrap` under the password-derived key
 * and in `recovery` under a recovery key; in version 1 `key` is the password-derived key itself.
 */
export type BackupKey = { key: string } & Partial<PasswordFields>;

type PasswordHeader = PasswordFields & {
  v: 1 | 2;
  kdf: 'argon2id';
  nonce: string;
  createdAt: string;
};

export type BackupHeader = PasswordHeader | { v: 3; nonce: string; createdAt: string };

export class WrongPasswordError extends Error {
  constructor() {
    super('That password does not open this backup');
  }
}

export class NotPasswordBackupError extends Error {
  constructor() {
    super('This backup opens with your Famic account, not a password');
  }
}

export class UnsupportedBackupError extends Error {
  constructor() {
    super('This backup was made by a newer version of Famic');
  }
}

/**
 * Two keys from one argon2id run under separate labels: one encrypts (the backup key itself in
 * version 1, the wrap of it in version 2), one only proves the password is right. Neither is the
 * raw argon2 output.
 */
async function passwordKeys(password: string, { m, t, p }: KdfParams, salt: Uint8Array) {
  // Only m, t and p: argon2 reads a `key` option as a secret pepper, and a stored key has one.
  const master = await argon2idAsync(utf8(password.normalize('NFKC')), salt, {
    m,
    t,
    p,
    dkLen: 32,
  });
  return {
    key: deriveBytes(master, undefined, 'famic-backup-key', 32),
    verifier: deriveBytes(master, undefined, 'famic-backup-verifier', 32),
  };
}

function wrap(kek: Uint8Array, key: Uint8Array): Wrap {
  const nonce = randomBytes(24);
  return { nonce: toBase64(nonce), key: toBase64(xchacha20poly1305(kek, nonce).encrypt(key)) };
}

function unwrap(kek: Uint8Array, wrapped: Wrap): Uint8Array {
  try {
    return xchacha20poly1305(kek, fromBase64(wrapped.nonce)).decrypt(fromBase64(wrapped.key));
  } catch {
    throw new WrongPasswordError();
  }
}

/**
 * A version 2 key for this password: a new random backup key under a fresh salt. Every password
 * change makes a new one, so an old password and an old copy of a backup open nothing newer.
 */
export async function deriveBackupKey(
  password: string,
  params: KdfParams = BACKUP_KDF,
): Promise<BackupKey & PasswordFields> {
  const salt = randomBytes(16);
  const derived = await passwordKeys(password, params, salt);
  const key = randomBytes(32);
  return {
    ...params,
    salt: toBase64(salt),
    key: toBase64(key),
    verifier: toBase64(derived.verifier),
    wrap: wrap(derived.key, key),
  };
}

/** A version 3 key: 32 random bytes, no password. */
export function newBackupKey(): BackupKey {
  return { key: toBase64(randomBytes(32)) };
}

/** Crockford base32: no I, L, O or U, so a printed key can't be misread. */
const BASE32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const RECOVERY_BYTES = 20;

const recoveryKek = (bytes: Uint8Array) =>
  deriveBytes(bytes, undefined, 'famic-backup-recovery', 32);

/** 20 random bytes as 32 characters in eight groups of four, e.g. `7K3M-…`. */
function formatRecoveryKey(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = ((value << 8) | byte) & 0xfff;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  return out.match(/.{4}/g)!.join('-');
}

/** Null for anything that isn't a recovery key. Case, spaces, dashes and O/I/L typos are forgiven. */
export function parseRecoveryKey(text: string): Uint8Array | null {
  const clean = text.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  if (clean.length !== 32 || [...clean].some((c) => !BASE32.includes(c))) return null;
  const bytes = new Uint8Array(RECOVERY_BYTES);
  let bits = 0;
  let value = 0;
  let i = 0;
  for (const c of clean) {
    value = ((value << 5) | BASE32.indexOf(c)) & 0xfff;
    bits += 5;
    if (bits >= 8) {
      bytes[i++] = (value >>> (bits - 8)) & 255;
      bits -= 8;
    }
  }
  return bytes;
}

/**
 * A new backup key for this password with a recovery key that also opens it. A new backup key each
 * time, so an earlier recovery key opens nothing newer. The text is shown once and never stored.
 */
export async function addRecoveryKey(
  password: string,
  params: KdfParams = BACKUP_KDF,
): Promise<{ recoveryKey: string; key: BackupKey }> {
  const key = await deriveBackupKey(password, params);
  const bytes = randomBytes(RECOVERY_BYTES);
  return {
    recoveryKey: formatRecoveryKey(bytes),
    key: { ...key, recovery: wrap(recoveryKek(bytes), fromBase64(key.key)) },
  };
}

/** A fresh random nonce every time: the key is reused across backups, the nonce never. */
export function sealBackup(backupKey: BackupKey, data: Uint8Array, now = new Date()): string {
  const nonce = randomBytes(24);
  const { key, salt, verifier, m, t, p, wrap: passwordWrap, recovery } = backupKey;
  const header: BackupHeader =
    salt === undefined || verifier === undefined || m === undefined
      ? { v: 3, nonce: toBase64(nonce), createdAt: now.toISOString() }
      : {
          v: passwordWrap ? 2 : 1,
          kdf: 'argon2id',
          m,
          t: t!,
          p: p!,
          salt,
          nonce: toBase64(nonce),
          verifier,
          createdAt: now.toISOString(),
          ...(passwordWrap ? { wrap: passwordWrap } : {}),
          ...(recovery ? { recovery } : {}),
        };
  const headerText = JSON.stringify(header);
  const ciphertext = xchacha20poly1305(fromBase64(key), nonce, utf8(headerText)).encrypt(data);
  return JSON.stringify({ header: headerText, ciphertext: toBase64(ciphertext) });
}

export function readBackupHeader(file: string): BackupHeader {
  const { header } = JSON.parse(file) as { header: string };
  const parsed = JSON.parse(header) as BackupHeader;
  if (parsed.v === 3) {
    if (typeof parsed.nonce !== 'string') throw new UnsupportedBackupError();
    return parsed;
  }
  if (parsed.kdf !== 'argon2id' || !(parsed.v === 1 || (parsed.v === 2 && parsed.wrap)))
    throw new UnsupportedBackupError();
  for (const name of ['m', 't', 'p'] as const) {
    const [min, max] = BACKUP_KDF_LIMITS[name];
    const value = parsed[name];
    if (!Number.isInteger(value) || value < min || value > max) throw new UnsupportedBackupError();
  }
  return parsed;
}

/** Whether a backup needs its password (versions 1 and 2) rather than the account's key. */
export const isPasswordBackup = (file: string) => readBackupHeader(file).v !== 3;

/**
 * Opens a version 1 or 2 backup with its password or, when it has one, its recovery key. Returns
 * the key it was sealed with, which also opens the attachments backed up under it.
 */
export async function openBackup(
  secret: string,
  file: string,
): Promise<{ data: Uint8Array; key: BackupKey }> {
  const header = readBackupHeader(file);
  if (header.v === 3) throw new NotPasswordBackupError();
  const { m, t, p, salt, verifier, wrap: passwordWrap, recovery } = header;
  const keyFor = (key: Uint8Array): BackupKey => ({
    m,
    t,
    p,
    salt,
    verifier,
    key: toBase64(key),
    ...(passwordWrap ? { wrap: passwordWrap } : {}),
    ...(recovery ? { recovery } : {}),
  });

  const recoveryBytes = recovery ? parseRecoveryKey(secret) : null;
  if (recovery && recoveryBytes) {
    try {
      const key = keyFor(unwrap(recoveryKek(recoveryBytes), recovery));
      return { data: openBackupWithKey(key, file), key };
    } catch {
      // A password can look like a recovery key; try it as one below.
    }
  }

  const derived = await passwordKeys(secret, header, fromBase64(salt));
  if (!equalBytes(derived.verifier, fromBase64(verifier))) throw new WrongPasswordError();
  const key = keyFor(passwordWrap ? unwrap(derived.key, passwordWrap) : derived.key);
  return { data: openBackupWithKey(key, file), key };
}

export function openBackupWithKey(key: BackupKey, file: string): Uint8Array {
  const { header, ciphertext } = JSON.parse(file) as { header: string; ciphertext: string };
  const nonce = fromBase64(readBackupHeader(file).nonce);
  try {
    return xchacha20poly1305(fromBase64(key.key), nonce, utf8(header)).decrypt(
      fromBase64(ciphertext),
    );
  } catch {
    throw new WrongPasswordError();
  }
}

import { createHash } from 'node:crypto';

import { eq } from 'drizzle-orm';

import { db } from '../db/client';
import { drivers } from '../drivers';
import { users } from '../db/schema';
import { requireSharedFamily } from './family-access.service';
import { announceFamilyChange } from './family-events.service';
import { listMyFamilies } from './family.service';
import { reencodeAvatar } from './avatar-image.service';
import { status } from '../utils/http-error.util';

/** What the picker hands over before the server shrinks it: a cropped phone photo, generously. */
export const MAX_AVATAR_UPLOAD_BYTES = 10 * 1024 * 1024;

const HASH = /^[0-9a-f]{64}$/;
// Beside the attachments, in their own folder: the attachment sweep only touches uuid names.
const pathOf = (hash: string) => `avatars/${hash}.webp`;

/** JPEG, PNG or WebP by their first bytes; anything else is refused before it is decoded. */
export function isSupportedImage(bytes: Uint8Array) {
  const at = (offset: number, ...values: number[]) =>
    values.every((value, i) => bytes[offset + i] === value);
  return (
    at(0, 0xff, 0xd8, 0xff) ||
    at(0, 0x89, 0x50, 0x4e, 0x47) ||
    (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50))
  );
}

/** The family re-reads members (and so the new face) now, not at their next sync. */
async function tellFamily(userId: string) {
  for (const { family } of await listMyFamilies(userId))
    void announceFamilyChange('PATCH', `/families/${family.id}`, 200);
}

/** Deletes a photo file nobody points at any more. Same picture, same name, so two people could share one. */
async function dropFile(hash: string | null) {
  if (!hash) return;
  const [other] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.avatarHash, hash))
    .limit(1);
  if (!other) await drivers().files.delete(pathOf(hash));
}

/**
 * Re-encodes the upload to a 512px WebP (which also drops EXIF, so no location leaves the phone),
 * stores it under its own hash and points the account at it.
 */
export async function setAvatar(userId: string, bytes: Uint8Array) {
  if (!bytes.length) throw status(400, { error: 'That photo is empty' });
  if (bytes.length > MAX_AVATAR_UPLOAD_BYTES) throw status(413, { error: 'That photo is too big' });
  if (!isSupportedImage(bytes)) throw status(415, { error: 'Use a JPEG, PNG or WebP photo' });
  const webp = await reencodeAvatar(bytes).catch(() => {
    throw status(415, { error: 'That photo could not be read' });
  });
  const hash = createHash('sha256').update(webp).digest('hex');
  await drivers().files.put(pathOf(hash), webp);

  const [before] = await db
    .select({ hash: users.avatarHash })
    .from(users)
    .where(eq(users.id, userId));
  const [updated] = await db
    .update(users)
    .set({ avatarHash: hash })
    .where(eq(users.id, userId))
    .returning();
  if (before?.hash !== hash) await dropFile(before?.hash ?? null);
  await tellFamily(userId);
  return updated!;
}

/** Back to the preset illustration. Also run on account deletion. */
export async function removeAvatar(userId: string, announce = true) {
  const [before] = await db
    .select({ hash: users.avatarHash })
    .from(users)
    .where(eq(users.id, userId));
  const [updated] = await db
    .update(users)
    .set({ avatarHash: null })
    .where(eq(users.id, userId))
    .returning();
  await dropFile(before?.hash ?? null);
  if (announce) await tellFamily(userId);
  return updated!;
}

/** The photo, for the person and their family only, and only the current one. */
export async function readAvatar(viewerId: string, userId: string, hash: string) {
  await requireSharedFamily(viewerId, userId);
  const [row] = await db.select({ hash: users.avatarHash }).from(users).where(eq(users.id, userId));
  if (!HASH.test(hash) || row?.hash !== hash) throw status(404, { error: 'No such photo' });
  const bytes = await drivers().files.get(pathOf(hash));
  if (!bytes) throw status(404, { error: 'No such photo' });
  return bytes;
}

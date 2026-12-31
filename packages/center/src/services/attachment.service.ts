import {
  ATTACHMENT_OVERHEAD,
  MAX_ATTACHMENT_BYTES,
  maxBytesOf,
  tooLargeMessage,
} from '@famic/crypto';
import { randomUUID } from 'node:crypto';

import { and, eq, isNull, sum } from 'drizzle-orm';

import { db } from '../db/client';
import { drivers } from '../drivers';
import { attachmentRecipients, attachments } from '../db/schema';
import { requireAttachments, settingsNow } from './center-settings.service';
import { requireFamilyDevices } from './family-access.service';
import { readCapped } from './link-preview.service';
import { mediaRulesOf } from './media-rules.service';
import { lockUser } from './user-lock.service';
import { status } from '../utils/http-error.util';

export const MAX_UPLOAD_BYTES = MAX_ATTACHMENT_BYTES + ATTACHMENT_OVERHEAD;

/** Waiting, not yet collected by every device. Stops one account from filling the disk. */
export const MAX_PENDING_BYTES_PER_USER = 500 * 1024 * 1024;

const SIGNED_URL_SECONDS = 60;

export const ATTACHMENT_TTL_MS = 30 * 24 * 60 * 60 * 1000;

// The id is a validated uuid, so it can't climb out of the folder.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const TOO_LARGE = { error: 'That file is too large for this center' };

/**
 * An upload's bytes, refused with 413 past the center's cap: from `content-length` before anything is
 * read, and while reading for a body that doesn't say or lies. The family's own cap is checked after.
 */
export async function readUpload(request: Request) {
  const cap = settingsNow().maxUploadBytes;
  if (Number(request.headers.get('content-length') ?? 0) > cap) throw status(413, TOO_LARGE);
  const bytes = await readCapped(request, cap);
  if (!bytes) throw status(413, TOO_LARGE);
  return bytes;
}

/** The checks before any byte is kept: attachments on, the recipients are family, and the size cap. */
async function admit(uploaderUserId: string, recipientDeviceIds: string[]) {
  requireAttachments();
  // The family's own limit, if an admin set one lower than the app's cap.
  const rules = await mediaRulesOf(uploaderUserId);
  const cap = Math.min(maxBytesOf(rules) + ATTACHMENT_OVERHEAD, settingsNow().maxUploadBytes);
  const deviceIds = [...new Set(recipientDeviceIds)];
  await requireFamilyDevices(uploaderUserId, deviceIds);
  return { cap, deviceIds, tooLarge: () => status(413, { error: tooLargeMessage(rules) }) };
}

/** Records the file under the uploader's quota; `write` puts the bytes last, so a failure rolls the rows back. */
function record(
  uploaderUserId: string,
  deviceIds: string[],
  id: string,
  size: number,
  write?: () => Promise<void>,
) {
  return db.transaction(async (tx) => {
    // Counted under a per-uploader lock, so parallel uploads can't each pass the quota.
    await lockUser(tx, uploaderUserId);
    const [pending] = await tx
      .select({ total: sum(attachments.size).mapWith(Number) })
      .from(attachments)
      .where(eq(attachments.uploaderUserId, uploaderUserId));
    if ((pending?.total ?? 0) + size > MAX_PENDING_BYTES_PER_USER) {
      throw status(429, { error: 'Too many files are still waiting to be downloaded' });
    }
    await tx.insert(attachments).values({ id, uploaderUserId, size });
    await tx
      .insert(attachmentRecipients)
      .values(deviceIds.map((deviceId) => ({ attachmentId: id, deviceId })));
    await write?.();
    return { id, size };
  });
}

/** Stores an encrypted file for the listed devices. The server can't open it: the key is in the E2E message. */
export async function storeAttachment(
  uploaderUserId: string,
  recipientDeviceIds: string[],
  bytes: Uint8Array,
) {
  const { cap, deviceIds, tooLarge } = await admit(uploaderUserId, recipientDeviceIds);
  if (bytes.length <= ATTACHMENT_OVERHEAD) throw status(400, { error: 'That file is empty' });
  if (bytes.length > cap) throw tooLarge();
  const id = randomUUID();
  return record(uploaderUserId, deviceIds, id, bytes.length, () => drivers().files.put(id, bytes));
}

/**
 * Stores an upload from its request. A files driver that can (`putStream`, the local disk) gets the
 * body as it arrives, capped while it streams; any other reads it whole first (`readUpload`).
 */
export async function storeUpload(
  uploaderUserId: string,
  recipientDeviceIds: string[],
  request: Request,
) {
  const { putStream } = drivers().files;
  if (!putStream || !request.body) {
    return storeAttachment(uploaderUserId, recipientDeviceIds, await readUpload(request));
  }
  const { cap, deviceIds, tooLarge } = await admit(uploaderUserId, recipientDeviceIds);
  if (Number(request.headers.get('content-length') ?? 0) > cap) throw tooLarge();
  const id = randomUUID();
  const size = await putStream.call(drivers().files, id, request.body, cap);
  if (size === null) throw tooLarge();
  try {
    if (size <= ATTACHMENT_OVERHEAD) throw status(400, { error: 'That file is empty' });
    return await record(uploaderUserId, deviceIds, id, size);
  } catch (error) {
    await drivers().files.delete(id);
    throw error;
  }
}

/**
 * The ciphertext, for a device it was addressed to; anyone else gets 404. Reading changes nothing:
 * the device acknowledges once it has the file saved (`ackAttachment`), so a download that dies
 * half way can be tried again.
 */
export async function fetchAttachment(
  deviceId: string,
  id: string,
): Promise<{ bytes: Uint8Array | Blob } | { url: string }> {
  const [recipient] = await db
    .select({ fetchedAt: attachmentRecipients.fetchedAt })
    .from(attachmentRecipients)
    .where(
      and(eq(attachmentRecipients.attachmentId, id), eq(attachmentRecipients.deviceId, deviceId)),
    );
  if (!recipient) throw status(404, { error: 'That file is no longer available' });

  // A store that serves files itself hands out a one-minute link instead of streaming them here.
  const url = await drivers().files.signedUrl?.(id, SIGNED_URL_SECONDS);
  if (url) return { url };
  const bytes = (await drivers().files.open?.(id)) ?? (await drivers().files.get(id));
  if (!bytes) throw status(404, { error: 'That file is no longer available' });
  return { bytes };
}

/** This device has the file. Once every recipient device has said so, it is deleted. */
export async function ackAttachment(deviceId: string, id: string) {
  await db
    .update(attachmentRecipients)
    .set({ fetchedAt: new Date() })
    .where(
      and(
        eq(attachmentRecipients.attachmentId, id),
        eq(attachmentRecipients.deviceId, deviceId),
        isNull(attachmentRecipients.fetchedAt),
      ),
    );

  const [waiting] = await db
    .select({ deviceId: attachmentRecipients.deviceId })
    .from(attachmentRecipients)
    .where(and(eq(attachmentRecipients.attachmentId, id), isNull(attachmentRecipients.fetchedAt)))
    .limit(1);
  const [exists] = await db
    .select({ id: attachments.id })
    .from(attachments)
    .where(eq(attachments.id, id));
  if (exists && !waiting) await deleteAttachments([id]);
}

async function deleteAttachments(ids: string[]) {
  for (const id of ids) {
    await db.delete(attachments).where(eq(attachments.id, id));
    await drivers().files.delete(id);
  }
}

/**
 * Files some device never collected, by the file's own age, so a file whose row went with a deleted
 * account goes too. Recipients whose device was removed drop out by cascade without triggering a
 * delete, so those wait for this sweep as well.
 */
export async function purgeExpiredAttachments(now = Date.now()): Promise<number> {
  const old = await drivers().files.olderThan(now - ATTACHMENT_TTL_MS);
  const expired = old.filter((name) => UUID.test(name));
  await deleteAttachments(expired);
  return expired.length;
}

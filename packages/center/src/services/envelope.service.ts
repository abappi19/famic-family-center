import { and, asc, count, eq, gt, inArray, type SQL } from 'drizzle-orm';

import { db } from '../db/client';
import { devices, envelopes } from '../db/schema';
import { onEnvelopesStored } from './delivery.service';
import { familyPeersOf } from './family-access.service';
import { status } from '../utils/http-error.util';

export const PULL_LIMIT = 200;
/** Per device. Past it the oldest are dropped, so a device left in a drawer can't fill the disk. */
export const MAX_WAITING = 5000;
/** One sender's share of a device's cap, so nobody can push out everyone else's messages. */
export const MAX_WAITING_PER_SENDER = 1000;

// ponytail: in memory, so a restart forgets the count; a column on devices if that ever matters.
const dropped = new Map<string, number>();

/** How many messages were dropped for this device since it last asked; asking resets it. */
export function takeDropped(deviceId: string) {
  const n = dropped.get(deviceId) ?? 0;
  dropped.delete(deviceId);
  return n;
}

/**
 * Drops `excess` of `where` and counts them against `deviceId`: receipts and other control
 * messages first, oldest first, so a long absence costs ticks before it costs anyone's words.
 */
async function dropOldest(deviceId: string, where: SQL | undefined, excess: number) {
  const oldest = db
    .select({ id: envelopes.id })
    .from(envelopes)
    .where(where)
    .orderBy(asc(envelopes.notify), asc(envelopes.createdAt))
    .limit(excess);
  const gone = await db
    .delete(envelopes)
    .where(inArray(envelopes.id, oldest))
    .returning({ notify: envelopes.notify });
  // Only lost messages are reported; a dropped receipt is not worth a line in the thread.
  const lost = gone.filter((row) => row.notify).length;
  if (lost) dropped.set(deviceId, (dropped.get(deviceId) ?? 0) + lost);
}

async function dropOverflow(senderUserId: string, deviceIds: string[]) {
  const mine = await db
    .select({ deviceId: envelopes.recipientDeviceId, n: count() })
    .from(envelopes)
    .where(
      and(
        inArray(envelopes.recipientDeviceId, deviceIds),
        eq(envelopes.senderUserId, senderUserId),
      ),
    )
    .groupBy(envelopes.recipientDeviceId)
    .having(gt(count(), MAX_WAITING_PER_SENDER));
  for (const { deviceId, n } of mine) {
    const where = and(
      eq(envelopes.recipientDeviceId, deviceId),
      eq(envelopes.senderUserId, senderUserId),
    );
    await dropOldest(deviceId, where, n - MAX_WAITING_PER_SENDER);
  }

  const over = await db
    .select({ deviceId: envelopes.recipientDeviceId, n: count() })
    .from(envelopes)
    .where(inArray(envelopes.recipientDeviceId, deviceIds))
    .groupBy(envelopes.recipientDeviceId)
    .having(gt(count(), MAX_WAITING));
  for (const { deviceId, n } of over)
    await dropOldest(deviceId, eq(envelopes.recipientDeviceId, deviceId), n - MAX_WAITING);
}

/** Only to devices of people the sender shares a family with, or the sender's own other devices. */
export async function storeEnvelopes(
  sender: { userId: string; deviceId: string },
  messages: { deviceId: string; ciphertext: string }[],
  {
    notify = true,
    hint,
    family,
    wake,
  }: { notify?: boolean; hint?: string; family?: boolean; wake?: boolean } = {},
) {
  const deviceIds = [...new Set(messages.map((message) => message.deviceId))];
  // One copy per device: repeats would only fill that device's waiting cap.
  if (deviceIds.length !== messages.length)
    throw status(400, { error: 'Each device can appear only once in a batch' });
  const peers = (await familyPeersOf(sender.userId)).map((peer) => peer.userId);
  const allowed = await db
    .select({ id: devices.id })
    .from(devices)
    .where(and(inArray(devices.id, deviceIds), inArray(devices.userId, [sender.userId, ...peers])));

  if (allowed.length !== deviceIds.length) {
    throw status(403, { error: 'One of those devices is not in your family' });
  }

  const stored = await db
    .insert(envelopes)
    .values(
      messages.map((message) => ({
        recipientDeviceId: message.deviceId,
        senderUserId: sender.userId,
        senderDeviceId: sender.deviceId,
        ciphertext: message.ciphertext,
        notify,
      })),
    )
    .returning();

  await dropOverflow(sender.userId, deviceIds);
  await onEnvelopesStored(stored, { senderUserId: sender.userId, notify, hint, family, wake });
  // The sender only needs to know which copies were stored, not its own ciphertext back.
  return stored.map(({ id, recipientDeviceId }) => ({ id, recipientDeviceId }));
}

export async function pendingEnvelopes(deviceId: string) {
  return db
    .select({
      id: envelopes.id,
      senderUserId: envelopes.senderUserId,
      senderDeviceId: envelopes.senderDeviceId,
      ciphertext: envelopes.ciphertext,
      createdAt: envelopes.createdAt,
    })
    .from(envelopes)
    .where(eq(envelopes.recipientDeviceId, deviceId))
    .orderBy(asc(envelopes.createdAt))
    .limit(PULL_LIMIT);
}

/** The server forgets an envelope the moment its device has it. Other devices' copies stay. */
export async function acknowledgeEnvelopes(deviceId: string, ids: string[]) {
  if (!ids.length) return 0;
  const deleted = await db
    .delete(envelopes)
    .where(and(eq(envelopes.recipientDeviceId, deviceId), inArray(envelopes.id, ids)))
    .returning({ id: envelopes.id });
  return deleted.length;
}

/** Messages waiting for this device that someone should hear about, for a badge without a pull. */
export async function pendingCount(deviceId: string) {
  const [row] = await db
    .select({ n: count() })
    .from(envelopes)
    .where(and(eq(envelopes.recipientDeviceId, deviceId), eq(envelopes.notify, true)));
  return row?.n ?? 0;
}

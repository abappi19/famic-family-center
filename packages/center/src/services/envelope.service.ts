import { and, asc, count, eq, gt, inArray, type SQL } from 'drizzle-orm';

import { db } from '../db/client';
import { envelopes } from '../db/schema';
import { type Later, onEnvelopesStored } from './delivery.service';
import { requireFamilyDevices } from './family-access.service';
import { withinBudget } from './rate-limit.service';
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

/** The waiting cap is counted at most this often per device; a burst past it waits that long. */
export const CAP_CHECK_MS = 60_000;
// ponytail: per process, so each Edge Function instance counts on its own; the cap may apply up to
// a minute late, which is the trade the user chose for two fewer queries per send.
const capChecked = new Map<string, number>();

/** The devices whose waiting cap is due a count now, marked as counted. */
function capDue(deviceIds: string[], now = Date.now()) {
  return deviceIds.filter((id) => {
    if (now - (capChecked.get(id) ?? 0) < CAP_CHECK_MS) return false;
    capChecked.set(id, now);
    return true;
  });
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

/**
 * Only to devices of people the sender shares a family with, or the sender's own other devices.
 * `later` carries what runs after the response (an Edge Function's `waitUntil`): the waiting-cap
 * cleanup, the realtime sends and the push, so the sender doesn't wait for them.
 */
export async function storeEnvelopes(
  sender: { userId: string; deviceId: string },
  messages: { deviceId: string; ciphertext: string }[],
  {
    notify = true,
    hint,
    family,
    wake,
  }: { notify?: boolean; hint?: string; family?: boolean; wake?: boolean } = {},
  later: Later = (work) => void work,
) {
  const deviceIds = [...new Set(messages.map((message) => message.deviceId))];
  // One copy per device: repeats would only fill that device's waiting cap.
  if (deviceIds.length !== messages.length)
    throw status(400, { error: 'Each device can appear only once in a batch' });
  await requireFamilyDevices(sender.userId, deviceIds);
  // A wake push rings the phone in every mode; past the sender's budget the copies still go out.
  if (wake && !(await withinBudget('wake', sender.userId))) wake = false;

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

  const due = capDue(deviceIds);
  if (due.length)
    later(
      dropOverflow(sender.userId, due).catch((error) =>
        console.warn('Waiting cap failed', error instanceof Error ? error.message : ''),
      ),
    );
  await onEnvelopesStored(
    stored,
    { senderUserId: sender.userId, notify, hint, family, wake },
    later,
  );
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

/**
 * `POST /envelopes/pull`: acknowledges `ack`, then answers the next page as `GET /envelopes` does,
 * so a pull of n pages costs n + 1 requests instead of 2n.
 */
export async function pullPage(deviceId: string, ack: string[] = []) {
  await acknowledgeEnvelopes(deviceId, ack);
  const rows = await pendingEnvelopes(deviceId);
  // How many were dropped past the cap; the client says so in the thread.
  return { envelopes: rows, hasMore: rows.length === PULL_LIMIT, dropped: takeDropped(deviceId) };
}

/** Messages waiting for this device that someone should hear about, for a badge without a pull. */
export async function pendingCount(deviceId: string) {
  const [row] = await db
    .select({ n: count() })
    .from(envelopes)
    .where(and(eq(envelopes.recipientDeviceId, deviceId), eq(envelopes.notify, true)));
  return row?.n ?? 0;
}

import { deviceTopic, type LiveEnvelope } from '@famic/shared';
import { inArray, sql } from 'drizzle-orm';

import { db } from '../db/client';
import { type AccessReason, devices, type envelopes } from '../db/schema';
import { drivers } from '../drivers';
import { push, type PushBatch } from './push.service';

export { deviceTopic };

/** Over this the message is sent in its nudge form (the free Supabase plan allows 256 KB). */
const MAX_MESSAGE_CHARS = 200_000;

type StoredEnvelope = typeof envelopes.$inferSelect;

type Message = object | ((deviceId: string) => object);

/** Work that must outlive the response: an Edge Function's `waitUntil`; elsewhere just started. */
export type Later = (work: Promise<unknown>) => void;
const now: Later = (work) => void work;

/** The same event with no `envelope` or `directory`, so the app fetches that item the old way. */
function nudgeForm(message: object) {
  const { envelope: _e, directory: _d, ...nudge } = message as Record<string, unknown>;
  return nudge;
}

/**
 * A message to every open socket of these devices, stamped with each device's next `seq`. Nothing
 * is stored; a closed socket misses it and sees the gap on its next message. A device that no
 * longer exists (just removed) gets the message without a `seq`.
 */
export async function publishTo(deviceIds: string[], message: Message, later: Later = now) {
  if (!deviceIds.length) return;
  const seqs = new Map<string, number>();
  try {
    const rows = await db
      .update(devices)
      .set({ liveSeq: sql`${devices.liveSeq} + 1` })
      .where(inArray(devices.id, deviceIds))
      .returning({ id: devices.id, seq: devices.liveSeq });
    for (const row of rows) seqs.set(row.id, row.seq);
  } catch (error) {
    console.warn('Realtime seq failed', error instanceof Error ? error.message : '');
  }
  const items = deviceIds.map((deviceId) => {
    const body = typeof message === 'function' ? message(deviceId) : message;
    const stamped = { ...body, seq: seqs.get(deviceId) };
    return {
      topic: deviceTopic(deviceId),
      message: JSON.stringify(stamped).length > MAX_MESSAGE_CHARS ? nudgeForm(stamped) : stamped,
    };
  });
  later(Promise.resolve(publishAll(items)));
}

/** Every message in one go where the driver can (`publishMany`), else one by one. */
function publishAll(items: { topic: string; message: object }[]) {
  const { publish } = drivers();
  if (publish.publishMany) return publish.publishMany(items);
  return Promise.all(items.map(({ topic, message }) => publish.publish(topic, message)));
}

/** A typing or viewing hint: no `seq`, since a lost one is harmless. */
export function publishHint(deviceIds: string[], message: object) {
  if (deviceIds.length)
    void publishAll(deviceIds.map((id) => ({ topic: deviceTopic(id), message })));
}

/**
 * Called after envelopes are stored, with each stored row (one per recipient device). The device
 * gets its own row in the message, the same one `GET /envelopes` returns, so it needs no pull. The
 * row stays queued until the device acks it. The server does not know which conversation a
 * ciphertext belongs to, so nothing else is said.
 *
 * Push notifications hook in here too, for devices with no open socket. The sender passes
 * `notify: false` for receipts, reactions, edits and status batches, which must not wake a phone
 * for a data push; a device in "hide content" mode goes by the batch's hint instead.
 */
export async function onEnvelopesStored(
  stored: StoredEnvelope[],
  batch: PushBatch,
  later: Later = now,
) {
  const deviceIds = stored.map((row) => row.recipientDeviceId);
  const byDevice = new Map(stored.map((row) => [row.recipientDeviceId, row]));
  await publishTo(
    deviceIds,
    (deviceId) => {
      const row = byDevice.get(deviceId)!;
      const envelope: LiveEnvelope = {
        id: row.id,
        senderUserId: row.senderUserId,
        senderDeviceId: row.senderDeviceId,
        ciphertext: row.ciphertext,
        createdAt: row.createdAt.toISOString(),
      };
      return { type: 'envelopes', envelope };
    },
    later,
  );
  // Not awaited: the sender's request should not wait on Google.
  later(push.notify(deviceIds, batch));
}

type Closable = { close: (code?: number, reason?: string) => void };

const sockets = new Map<string, Set<Closable>>();

export function trackSocket(deviceId: string, socket: Closable) {
  const set = sockets.get(deviceId) ?? new Set();
  set.add(socket);
  sockets.set(deviceId, set);
}

export function untrackSocket(deviceId: string, socket: Closable) {
  sockets.get(deviceId)?.delete(socket);
  if (!sockets.get(deviceId)?.size) sockets.delete(deviceId);
}

/**
 * A signed-out or removed device stops hearing nudges at once, not when its socket next drops. A
 * realtime service with no sockets here hears `signed-out` on the device's topic instead.
 */
export function closeDeviceSockets(deviceId: string, reason?: AccessReason) {
  void publishTo([deviceId], { type: 'signed-out', ...(reason && { reason }) });
  for (const socket of sockets.get(deviceId) ?? []) socket.close(4401, reason ?? 'Signed out');
  sockets.delete(deviceId);
}

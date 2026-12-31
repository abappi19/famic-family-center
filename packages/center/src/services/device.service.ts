import { verifyIdentityKey, verifySignedPrekey } from '@famic/crypto';
import { and, eq, inArray, isNotNull, type SQL } from 'drizzle-orm';

import { db } from '../db/client';
import { type AccessReason, devices, sessions, type Device } from '../db/schema';
import { closeDeviceSockets } from './delivery.service';
import { status } from '../utils/http-error.util';

/** What the app says about itself for the linked devices list (schema in `routes/devices`). */
export type DeviceDetails = Partial<Pick<Device, 'model' | 'os' | 'browser' | 'appVersion'>>;

/** A device as its owner sees it: whether it can be woken by a push, never the token. */
export type PublicDevice = Omit<Device, 'pushToken'> & { hasPush: boolean };

export function toPublicDevice(device: Device): PublicDevice {
  const { pushToken, ...rest } = device;
  return { ...rest, hasPush: !!pushToken };
}

export async function findDevice(deviceId: string) {
  const [device] = await db.select().from(devices).where(eq(devices.id, deviceId)).limit(1);
  return device ?? null;
}

/**
 * Clients verify these too; checking at upload means a broken or hostile client cannot publish a
 * bundle that every other device would then refuse.
 */
export function requireValidKeys(keys: {
  signingKey: string;
  identityKey?: string;
  identityKeySignature?: string;
  signedPrekey: string;
  signedPrekeySignature: string;
}) {
  const identityOk =
    keys.identityKey === undefined ||
    verifyIdentityKey({
      signingKey: keys.signingKey,
      identityKey: keys.identityKey,
      identityKeySignature: keys.identityKeySignature ?? '',
    });
  if (!identityOk || !verifySignedPrekey(keys)) {
    throw status(400, { error: 'The key signatures do not verify' });
  }
}

/**
 * Deletes devices (sessions, prekeys and pending envelopes cascade) and drops their live sockets.
 * Every removal goes through here so none of them leaves a socket still listening. Browsers a
 * removed phone linked lose their socket too; their next request is refused (`companionProblem`).
 */
export async function deleteDevices(where: SQL | undefined, reason?: AccessReason) {
  const { removed, linked } = await db.transaction(async (tx) => {
    // Read before the delete, which nulls `parent_device_id`.
    const children = await tx
      .select({ deviceId: sessions.deviceId })
      .from(sessions)
      .innerJoin(devices, eq(devices.id, sessions.parentDeviceId))
      .where(and(where, isNotNull(sessions.deviceId)));
    // A browser outlives its phone until it next asks the server, so it stops getting pushes now.
    const childIds = children.map((c) => c.deviceId!);
    if (childIds.length)
      await tx
        .update(devices)
        .set({ pushToken: null })
        .where(and(inArray(devices.id, childIds), eq(devices.platform, 'web')));
    const gone = await tx.delete(devices).where(where).returning({ id: devices.id });
    return { removed: gone, linked: children };
  });
  for (const { id } of removed) closeDeviceSockets(id, reason);
  for (const { deviceId } of linked) closeDeviceSockets(deviceId!, reason);
  return removed.length;
}

export const ownDevice = (deviceId: string, userId: string) =>
  and(eq(devices.id, deviceId), eq(devices.userId, userId));

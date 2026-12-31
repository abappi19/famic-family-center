import type { PushRegistration } from '@famic/shared';
import { count, eq } from 'drizzle-orm';

import { db } from '../db/client';
import { devices, oneTimePrekeys, type Device } from '../db/schema';
import { status } from '../utils/http-error.util';
import { findDevice, requireValidKeys } from './device.service';
import { storedPushTarget } from './push/push-target.util';

const MAX_PREKEYS = 200;

export async function countPrekeys(deviceId: string) {
  const [row] = await db
    .select({ count: count() })
    .from(oneTimePrekeys)
    .where(eq(oneTimePrekeys.deviceId, deviceId));
  return row?.count ?? 0;
}

/** Returns the count after the upload. */
export async function addPrekeys(
  deviceId: string,
  prekeys: { keyId: number; publicKey: string }[],
) {
  if ((await countPrekeys(deviceId)) + prekeys.length > MAX_PREKEYS) {
    throw status(400, { error: `A device holds at most ${MAX_PREKEYS} one-time prekeys` });
  }
  if (prekeys.length) {
    await db
      .insert(oneTimePrekeys)
      .values(prekeys.map((key) => ({ ...key, deviceId })))
      // A retried upload sends the same key ids again; the first copy wins.
      .onConflictDoNothing();
  }
  return countPrekeys(deviceId);
}

/**
 * Weekly rotation. The device keeps the previous signed prekey's secret for a while, because a
 * session started from the old bundle can still arrive after this.
 */
export async function rotateSignedPrekey(
  deviceId: string,
  keys: { signedPrekeyId: number; signedPrekey: string; signedPrekeySignature: string },
) {
  const device = await findDevice(deviceId);
  requireValidKeys({ ...keys, signingKey: device!.signingKey });
  await db.update(devices).set(keys).where(eq(devices.id, deviceId));
}

/**
 * Where this device's wakes go. An older app sends only a raw FCM token, which a center no longer
 * uses: that clears the registration, so the device gets no push while closed, and no error.
 */
export async function setPushToken(
  deviceId: string,
  push: PushRegistration | null | undefined,
  pushMode?: Device['pushMode'],
) {
  await db
    .update(devices)
    .set({ pushToken: storedPushTarget(push), ...(pushMode && { pushMode }) })
    .where(eq(devices.id, deviceId));
}

/** Settings → Notifications. The next push already follows it. */
export async function setPushMode(deviceId: string, pushMode: Device['pushMode']) {
  await db.update(devices).set({ pushMode }).where(eq(devices.id, deviceId));
}

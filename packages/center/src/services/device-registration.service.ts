import { count, eq } from 'drizzle-orm';

import { db } from '../db/client';
import { devices, sessions } from '../db/schema';
import { status } from '../utils/http-error.util';
import { closeDeviceSockets } from './delivery.service';
import {
  deleteDevices,
  type DeviceDetails,
  ownDevice,
  requireValidKeys,
  toPublicDevice,
} from './device.service';
import { lockUser } from './user-lock.service';

/** Every message is encrypted once per device, so devices are capped. */
export const MAX_DEVICES = 10;

export type NewDevice = DeviceDetails & {
  name: string;
  platform?: 'android' | 'web';
  identityKey: string;
  identityKeySignature: string;
  signingKey: string;
  signedPrekeyId: number;
  signedPrekey: string;
  signedPrekeySignature: string;
};

export async function listDevices(userId: string) {
  const rows = await db.select().from(devices).where(eq(devices.userId, userId));
  return rows.map(toPublicDevice);
}

export async function registerDevice(
  who: { userId: string; sessionId: string; deviceId: string | null },
  input: NewDevice,
) {
  const { userId, sessionId, deviceId } = who;
  requireValidKeys(input);
  const device = await db.transaction(async (tx) => {
    // One registration per account at a time, so two at once can't both pass the cap.
    await lockUser(tx, userId);
    const [owned] = await tx.select({ n: count() }).from(devices).where(eq(devices.userId, userId));
    if (!deviceId && owned!.n >= MAX_DEVICES)
      throw status(409, {
        error: `You have ${MAX_DEVICES} devices. Remove one to add this one.`,
      });
    const [created] = await tx
      .insert(devices)
      .values({ ...input, userId })
      .returning();
    // Attach first: deleting the old device cascades to sessions still pointing at it.
    await tx.update(sessions).set({ deviceId: created!.id }).where(eq(sessions.id, sessionId));
    // Registering again from the same session (a reinstall that kept the token) replaces the
    // old device, so it does not linger and keep receiving copies nobody can read.
    if (deviceId) await tx.delete(devices).where(eq(devices.id, deviceId));
    return created!;
  });
  if (deviceId) closeDeviceSockets(deviceId);
  return toPublicDevice(device);
}

/**
 * Removing a device cascades to its sessions, prekeys and pending envelopes, so a lost phone is
 * signed out and stops being sent to in one step.
 */
export async function removeDevice(userId: string, id: string) {
  const deleted = await deleteDevices(ownDevice(id, userId));
  if (!deleted) throw status(404, { error: 'No such device' });
}

/** Any of the user's own devices can rename any other, from the linked devices list. */
export async function renameDevice(userId: string, id: string, name: string) {
  const [renamed] = await db
    .update(devices)
    .set({ name })
    .where(ownDevice(id, userId))
    .returning({ id: devices.id });
  if (!renamed) throw status(404, { error: 'No such device' });
}

/** The app reports its model, OS, browser and version on launch, so an update shows in the list. */
export async function setDeviceDetails(id: string, details: DeviceDetails) {
  await db.update(devices).set(details).where(eq(devices.id, id));
}

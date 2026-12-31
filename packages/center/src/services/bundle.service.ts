import { and, eq, ne, sql } from 'drizzle-orm';

import { db } from '../db/client';
import { devices, oneTimePrekeys } from '../db/schema';
import { publishTo } from './delivery.service';

/**
 * A device is told to upload more one-time prekeys when a handout leaves it with this many: once
 * on the way down (6 to this), and again when the last one goes, in case the first was missed.
 */
export const LOW_PREKEYS = 5;

/**
 * One prekey bundle per device, each taking one one-time prekey. The delete and the read are one
 * statement with `SKIP LOCKED`, so two callers racing can never be handed the same key.
 */
export async function takeBundles(
  userId: string,
  options: { deviceId?: string; exceptDeviceId?: string | null },
) {
  const filters = [eq(devices.userId, userId)];
  if (options.deviceId) filters.push(eq(devices.id, options.deviceId));
  if (options.exceptDeviceId) filters.push(ne(devices.id, options.exceptDeviceId));

  const rows = await db
    .select()
    .from(devices)
    .where(and(...filters));

  const low: string[] = [];
  let pending: Promise<unknown> | undefined;
  const bundles = await Promise.all(
    rows.map(async (device) => {
      const [key] = await db
        .delete(oneTimePrekeys)
        .where(
          eq(
            oneTimePrekeys.id,
            sql`(select id from ${oneTimePrekeys} where device_id = ${device.id}
                 order by key_id limit 1 for update skip locked)`,
          ),
        )
        .returning({ keyId: oneTimePrekeys.keyId, publicKey: oneTimePrekeys.publicKey });

      if (key) {
        const [{ left }] = await db
          .select({ left: sql<number>`count(*)::int` })
          .from(oneTimePrekeys)
          .where(eq(oneTimePrekeys.deviceId, device.id));
        if (left === LOW_PREKEYS || left === 0) low.push(device.id);
      }

      return {
        deviceId: device.id,
        userId: device.userId,
        signingKey: device.signingKey,
        identityKey: device.identityKey,
        identityKeySignature: device.identityKeySignature,
        signedPrekeyId: device.signedPrekeyId,
        signedPrekey: device.signedPrekey,
        signedPrekeySignature: device.signedPrekeySignature,
        // Null once a device has run out: the client then agrees on the signed prekey alone.
        oneTimePrekey: key ?? null,
      };
    }),
  );
  // Awaited, not left running: an Edge Function may stop once it has answered.
  await publishTo(low, { type: 'prekeys-low' }, (work) => void (pending = work));
  await pending;
  return bundles;
}

import { and, eq, ne, sql } from 'drizzle-orm';

import { db } from '../db/client';
import { devices, oneTimePrekeys } from '../db/schema';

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

  return Promise.all(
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
}

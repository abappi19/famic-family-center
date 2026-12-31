import { eq } from 'drizzle-orm';

import { db } from '../db/client';
import { devices, sessions } from '../db/schema';
import { deleteDevices } from './device.service';
import { forgetCachedSessions } from './session.service';

/**
 * Ends a person's access to this center when they leave their family (removed, departed, or the
 * family deleted); a person is in one family per center. Their devices go with their sessions, so
 * their next request is a 401 and their open sockets hear `signed-out` at once
 * (`closeDeviceSockets`); the phone drops to local mode. Their account stays, so an invite can
 * bring them back.
 */
export async function endCenterAccess(userId: string) {
  await deleteDevices(eq(devices.userId, userId));
  // Sessions that never registered a device are in no device list.
  await db.delete(sessions).where(eq(sessions.userId, userId));
  forgetCachedSessions(userId);
}

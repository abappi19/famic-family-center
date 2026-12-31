import { and, eq, gt, isNotNull, or } from 'drizzle-orm';

import { db } from '../db/client';
import { devices, familyMembers } from '../db/schema';
import { requireMember } from './family-access.service';
import { getFamily, listMembers, listMyFamilies } from './family.service';

/**
 * A device with no push token and no word for this long is an old record (a reinstalled or lost
 * phone). It is left out, so nobody waits on setting up a session with it; its owner still sees it
 * in their linked devices and can remove it.
 */
export const DEVICE_STALE_MS = 30 * 24 * 60 * 60_000;

/** `GET /families`: each family with my role and membership status. */
export async function familiesOf(userId: string) {
  const rows = await listMyFamilies(userId);
  return rows.map(({ family, role, status }) => ({ ...family, role, status }));
}

/** `GET /families/:id`: the family and its members, plus the pending ones for admins. */
export async function familyDetail(familyId: string, userId: string) {
  const me = await requireMember(familyId, userId);
  return {
    family: await getFamily(familyId),
    members: await listMembers(familyId),
    // Waiting for approval; only admins see them.
    pending: me.role === 'admin' ? await listMembers(familyId, 'pending') : [],
    role: me.role,
  };
}

/**
 * Every member's devices with their public identity keys: who a family message fans out to, and
 * what each client compares against to notice a new device or a changed key.
 */
export async function familyDevices(familyId: string, userId: string) {
  await requireMember(familyId, userId);
  return db
    .select({
      id: devices.id,
      userId: devices.userId,
      name: devices.name,
      signingKey: devices.signingKey,
      identityKey: devices.identityKey,
      identityKeySignature: devices.identityKeySignature,
      createdAt: devices.createdAt,
    })
    .from(devices)
    .innerJoin(familyMembers, eq(familyMembers.userId, devices.userId))
    .where(
      and(
        eq(familyMembers.familyId, familyId),
        eq(familyMembers.status, 'active'),
        or(
          isNotNull(devices.pushToken),
          gt(devices.lastSeenAt, new Date(Date.now() - DEVICE_STALE_MS)),
        ),
      ),
    );
}

/**
 * `GET /v1/directory`: the three directory GETs in one, for the person's active family, as
 * `family-changed` carries them. Only `families` when they have no active family.
 */
export async function directoryOf(userId: string) {
  const families = await familiesOf(userId);
  const active = families.find((f) => f.status === 'active');
  if (!active) return { families };
  const [{ members, pending, role }, theirDevices] = await Promise.all([
    familyDetail(active.id, userId),
    familyDevices(active.id, userId),
  ]);
  return { families, family: { members, pending, role }, devices: theirDevices };
}

import { and, eq, inArray } from 'drizzle-orm';

import { db } from '../db/client';
import { devices, families, familyMembers, users } from '../db/schema';
import type { DirectorySnapshot } from '@famic/shared';

import { settingsNow } from './center-settings.service';
import { publishTo } from './delivery.service';
import { familiesOf, familyDetail, familyDevices } from './family-directory.service';
import { push } from './push.service';

const FAMILY_WRITE = /^\/families\/([0-9a-f-]{36})(?:\/(todos|expenses|sync))?(?:\/|$)/;

/** What the three directory GETs return to this member, in one. */
async function directoryFor(familyId: string, userId: string): Promise<DirectorySnapshot> {
  const [mine, detail, theirDevices] = await Promise.all([
    familiesOf(userId),
    familyDetail(familyId, userId),
    familyDevices(familyId, userId),
  ]);
  const { members: people, pending, role } = detail;
  // Dates here are the strings they become on the wire, which is what the type describes.
  return {
    families: mine,
    family: { members: people, pending, role },
    devices: theirDevices,
  } as unknown as DirectorySnapshot;
}

/**
 * Tells every device in a family that the family itself changed (name, members, roles, devices),
 * with each member's directory as they would read it from the GETs, so the app re-reads nothing.
 * Called once for every successful write under `/families/:id`, so no route has to remember.
 * Todo and expense changes travel as envelopes and are not announced here.
 */
export async function announceFamilyChange(method: string, path: string, statusCode: number) {
  if (method === 'GET' || statusCode >= 300) return;
  const match = FAMILY_WRITE.exec(path);
  if (!match || match[2]) return;
  const familyId = match[1]!;
  const rows = await db
    .select({ id: devices.id, userId: devices.userId })
    .from(devices)
    .where(
      inArray(
        devices.userId,
        db
          .select({ id: familyMembers.userId })
          .from(familyMembers)
          .where(and(eq(familyMembers.familyId, familyId), eq(familyMembers.status, 'active'))),
      ),
    );
  const userIds = [...new Set(rows.map((row) => row.userId))];
  // A member whose directory can't be built still hears the change, in its nudge form.
  const directories = new Map(
    await Promise.all(
      userIds.map(
        async (userId) =>
          [userId, await directoryFor(familyId, userId).catch(() => undefined)] as const,
      ),
    ),
  );
  const userOf = new Map(rows.map((row) => [row.id, row.userId]));
  await publishTo(
    rows.map((row) => row.id),
    (deviceId) => ({
      type: 'family-changed',
      scope: 'family',
      familyId,
      directory: directories.get(userOf.get(deviceId)!),
    }),
  );
}

export type MemberEvent = 'requested' | 'joined' | 'approved' | 'declined' | 'removed' | 'left';

async function members(familyId: string, admins = false) {
  const rows = await db
    .select({ id: familyMembers.userId })
    .from(familyMembers)
    .where(
      and(
        eq(familyMembers.familyId, familyId),
        eq(familyMembers.status, 'active'),
        admins ? eq(familyMembers.role, 'admin') : undefined,
      ),
    );
  return rows.map((row) => row.id);
}

async function nameOf(userId: string) {
  const [row] = await db.select({ name: users.fullName }).from(users).where(eq(users.id, userId));
  return row?.name ?? 'Someone';
}

/**
 * Pushes who joined, asked to join or left to the people it concerns. `actorId` did it, `userId` is
 * the member it happened to (the same person for `requested` and `left`). Never throws.
 */
export async function announceMemberEvent(
  familyId: string,
  event: MemberEvent,
  actorId: string,
  userId: string,
) {
  try {
    const [family] = await db
      .select({ name: families.name })
      .from(families)
      .where(eq(families.id, familyId));
    const title = family?.name ?? settingsNow().name;
    const tag = `member:${familyId}:${userId}`;
    const send = async (to: string[], body: string) => {
      if (to.length) await push.notice(to, { title, body, tag, familyId });
    };
    const [actor, user] = await Promise.all([nameOf(actorId), nameOf(userId)]);
    const others = async () =>
      (await members(familyId)).filter((id) => id !== actorId && id !== userId);

    switch (event) {
      case 'requested':
        // The join came in on /invites, which the family-changed nudge doesn't watch. Awaited, so
        // an Edge Function's `waitUntil` on this event keeps the isolate alive until it is sent.
        return await Promise.all([
          announceFamilyChange('POST', `/families/${familyId}`, 200),
          send(await members(familyId, true), `${user} asked to join the family`),
        ]);
      case 'joined':
        // From an invite locked to their email: in at once, with no admin to approve.
        return await Promise.all([
          announceFamilyChange('POST', `/families/${familyId}`, 200),
          send(await others(), `${user} joined the family`),
        ]);
      case 'approved':
        return await Promise.all([
          send([userId], `${actor} accepted your request to join`),
          send(await others(), `${user} joined the family`),
        ]);
      case 'declined':
        return await send([userId], 'Your request to join wasn’t accepted');
      case 'removed':
        return await send([userId], `${actor} removed you from the family`);
      case 'left':
        return await send(await others(), `${user} left the family`);
    }
  } catch (error) {
    console.warn('Member event push failed', error instanceof Error ? error.message : '');
  }
}

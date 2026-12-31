import { eq } from 'drizzle-orm';

import { db } from '../db/client';
import { users } from '../db/schema';
import { status } from '../utils/http-error.util';
import { toPublicUser } from '../utils/public-user.util';
import { ageBand } from '../utils/sharing-policy.util';
import { birthdateOf } from './birthdate.service';
import { announceFamilyChange } from './family-events.service';
import { listMyFamilies } from './family.service';
import { relationOf } from './relationship.service';

export type ProfileFields = {
  fullName?: string;
  avatar?: number;
  availability?: 'busy' | 'away' | null;
};

export async function updateProfile(userId: string, fields: ProfileFields) {
  const [updated] = await db.update(users).set(fields).where(eq(users.id, userId)).returning();
  // Your name, picture and the dot on your face are for your family to see now, not at their
  // next sync: every field this route sets is on the member list they read.
  for (const { family } of await listMyFamilies(userId))
    void announceFamilyChange('PATCH', `/families/${family.id}`, 200);
  return toPublicUser(updated!);
}

/** True when this account may agree to the terms alone: not a declared minor, or a stored adult birthdate. */
async function mayAcceptAlone(userId: string, declaredMinor: boolean) {
  if (!declaredMinor) return true;
  const birthdate = await birthdateOf(userId);
  return birthdate !== null && ageBand(birthdate) === 'adult';
}

/**
 * Records agreement to a version of the privacy policy and terms. A person accepts for themselves;
 * a parent accepts for their child with `forUserId`. Someone who said they are under 18 can't
 * accept alone (Bangladesh: a minor can't contract and a parent consents to the data until 18).
 */
export async function acceptPolicy(
  user: { id: string; declaredMinor: boolean },
  version: string,
  forUserId?: string,
) {
  const targetId = forUserId ?? user.id;
  const [target] = await db.select().from(users).where(eq(users.id, targetId)).limit(1);
  if (!target) throw status(404, { error: 'No such user' });

  if (targetId === user.id) {
    if (!(await mayAcceptAlone(user.id, user.declaredMinor))) {
      throw status(403, { error: 'A parent or guardian has to accept the terms for you' });
    }
  } else if ((await relationOf(user.id, targetId)) !== 'parent') {
    throw status(404, { error: 'No such user' });
  }

  const [updated] = await db
    .update(users)
    .set({
      policyVersion: version,
      policyAcceptedAt: new Date(),
      policyAcceptedBy: targetId === user.id ? null : user.id,
    })
    .where(eq(users.id, targetId))
    .returning();
  // A parent accepting for their child doesn't get the child's Google account with it.
  const shown = toPublicUser(updated!);
  return targetId === user.id ? shown : { ...shown, googleSub: null, email: null };
}

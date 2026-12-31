import { and, eq } from 'drizzle-orm';

import { db } from '../db/client';
import { birthdates, familyMembers } from '../db/schema';
import { ageBand, type AgeBand } from '../utils/sharing-policy.util';
import { hasConfirmedParent, relationOf } from './relationship.service';
import { status } from '../utils/http-error.util';

async function storedBirthdate(userId: string) {
  const [row] = await db.select().from(birthdates).where(eq(birthdates.userId, userId)).limit(1);
  return row ?? null;
}

export async function birthdateOf(userId: string) {
  return (await storedBirthdate(userId))?.birthdate ?? null;
}

export async function hasChildRole(userId: string) {
  const [row] = await db
    .select({ role: familyMembers.role })
    .from(familyMembers)
    .where(
      and(
        eq(familyMembers.userId, userId),
        eq(familyMembers.status, 'active'),
        eq(familyMembers.role, 'child'),
      ),
    )
    .limit(1);
  return Boolean(row);
}

/**
 * Without a birthdate, somebody with the child role or a confirmed parent counts as under 13, so a
 * child can't escape their parents' settings by never entering one. A parent setting it settles it.
 */
export async function ageBandOf(userId: string): Promise<AgeBand> {
  const birthdate = await birthdateOf(userId);
  if (birthdate) return ageBand(birthdate);
  return (await hasChildRole(userId)) || (await hasConfirmedParent(userId)) ? 'under13' : 'adult';
}

const RANK: Record<AgeBand, number> = { under13: 0, teen: 1, adult: 2 };

/**
 * An adult enters and fixes their own. A confirmed parent sets a child's, which makes it the
 * parent's to change from then on, in or out of a family. A parent never moves a stored adult, nor
 * moves a child into a younger age group.
 */
export async function setBirthdate(editorId: string, userId: string, birthdate: string) {
  if (new Date(`${birthdate}T00:00:00Z`) > new Date()) {
    throw status(400, { error: 'That date is in the future' });
  }
  const stored = await storedBirthdate(userId);
  const byParent = editorId !== userId;

  if (!byParent && (stored?.setByParent || (await ageBandOf(userId)) !== 'adult')) {
    throw status(403, { error: 'Ask a parent to change your birthdate' });
  }
  if (byParent) {
    if ((await relationOf(editorId, userId)) !== 'parent') {
      throw status(404, { error: 'No such user' });
    }
    const from = stored && ageBand(stored.birthdate);
    if (from === 'adult') throw status(403, { error: 'An adult sets their own birthdate' });
    if (from && RANK[ageBand(birthdate)] < RANK[from]) {
      throw status(403, { error: 'A birthdate can’t move to a younger age group' });
    }
  }

  await db
    .insert(birthdates)
    .values({ userId, birthdate, setByParent: byParent })
    .onConflictDoUpdate({
      target: birthdates.userId,
      set: { birthdate, setByParent: byParent || Boolean(stored?.setByParent) },
    });
}

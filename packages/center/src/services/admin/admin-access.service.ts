import { and, eq } from 'drizzle-orm';

import { db } from '../../db/client';
import { families, familyMembers } from '../../db/schema';
import { status } from '../../utils/http-error.util';
import { authenticate, bearerToken } from '../session.service';
import { operatorSessionIsLive } from './operator.service';

/**
 * The admin API's guard: a member session whose role in the center's one family is `admin`
 * (the owner is one), or, until the operator login goes, a live operator token.
 */
export async function requireAdmin(authorization: string | null | undefined) {
  const token = bearerToken(authorization);
  if (token && (await operatorSessionIsLive(token))) return;
  const { user } = await authenticate(token);
  const [member] = await db
    .select({ role: familyMembers.role })
    .from(familyMembers)
    .innerJoin(families, eq(families.id, familyMembers.familyId))
    .where(and(eq(familyMembers.userId, user.id), eq(familyMembers.status, 'active')))
    .limit(1);
  if (member?.role !== 'admin') throw status(403, { error: 'Only a family admin can do that' });
}

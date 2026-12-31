import { and, eq } from 'drizzle-orm';

import { db } from '../../db/client';
import { familyMembers } from '../../db/schema';
import { centerFamily } from '../family.service';
import { status } from '../../utils/http-error.util';
import { authenticate, bearerToken } from '../session.service';
import { operatorSessionIsLive } from './operator.service';

/**
 * The admin API's guard: a member session whose role in the center's family is `admin`
 * (the owner is one), or, until the operator login goes, a live operator token.
 */
export async function requireAdmin(authorization: string | null | undefined) {
  const token = bearerToken(authorization);
  if (token && (await operatorSessionIsLive(token))) return;
  const { user } = await authenticate(token);
  // Only the center's family counts: an admin of a family someone else made here is no center admin.
  const family = await centerFamily();
  const [member] = family
    ? await db
        .select({ role: familyMembers.role })
        .from(familyMembers)
        .where(
          and(
            eq(familyMembers.familyId, family.id),
            eq(familyMembers.userId, user.id),
            eq(familyMembers.status, 'active'),
          ),
        )
        .limit(1)
    : [];
  if (member?.role !== 'admin') throw status(403, { error: 'Only a family admin can do that' });
}

import { joinUrl, type AdminCreateFamilyResponse } from '@famic/shared';
import { eq } from 'drizzle-orm';

import { db } from '../../db/client';
import { families, ownerInvite } from '../../db/schema';
import { status } from '../../utils/http-error.util';
import { centerFamily } from '../family.service';
import { createInvite, INVITE_TTL_MS, newInviteCode } from '../invite.service';
import { requireAdmin } from './admin-access.service';
import { verifySetupToken } from './operator.service';

/**
 * `POST /admin/api/v1/families`. With `setupToken` it is the deploy CLI's call: allowed only while
 * the center has no family, so the token can't mint invites into a family that exists. Without it,
 * an admin as on every other admin route.
 */
export async function adminFamilyInvite(
  body: { name: string; setupToken?: string },
  authorization: string | null | undefined,
  apiUrl: string,
) {
  if (body.setupToken === undefined) await requireAdmin(authorization);
  else {
    verifySetupToken(body.setupToken);
    const [family] = await db.select({ id: families.id }).from(families).limit(1);
    if (family) throw status(409, { error: 'This center already has a family' });
  }
  return centerFamilyInvite(body.name, apiUrl);
}

/**
 * A center holds one family. Once someone created it, this is a normal invite into it. Before that,
 * the family is only reserved here (a family needs a user to create it, and the operator isn't
 * one): the same code comes back until it expires, then a new one for the same `familyId`.
 * TODO(ws1): redeem the owner invite in sign-up / `POST /invites/:code`, creating the family.
 */
export async function centerFamilyInvite(
  name: string,
  apiUrl: string,
  now = Date.now(),
): Promise<AdminCreateFamilyResponse> {
  const family = await centerFamily();
  if (family) {
    const invite = await createInvite(family.id, family.createdBy);
    return reply(apiUrl, family.id, invite.code, invite.expiresAt);
  }

  const [reserved] = await db.select().from(ownerInvite).where(eq(ownerInvite.id, 1));
  if (reserved && reserved.expiresAt.getTime() > now) {
    return reply(apiUrl, reserved.familyId, reserved.code, reserved.expiresAt);
  }
  const fresh = { code: newInviteCode(), expiresAt: new Date(now + INVITE_TTL_MS) };
  const [row] = await db
    .insert(ownerInvite)
    .values({ id: 1, name, ...fresh })
    .onConflictDoUpdate({ target: ownerInvite.id, set: fresh })
    .returning();
  return reply(apiUrl, row!.familyId, row!.code, row!.expiresAt);
}

const reply = (apiUrl: string, familyId: string, code: string, expiresAt: Date) => ({
  familyId,
  invite: { code, link: joinUrl(apiUrl, code), expiresAt: expiresAt.getTime() },
});

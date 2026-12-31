import { policyCategory } from '@famic/crypto';
import { and, eq } from 'drizzle-orm';

import { db } from '../db/client';
import {
  SHARING_CATEGORIES,
  type SharingAccess,
  sharingPolicies,
  type SharingCategory,
} from '../db/schema';
import { defaultRule, mayEdit, type AgeBand } from '../utils/sharing-policy.util';
import { ageBandOf, birthdateOf } from './birthdate.service';
import { familyPeersOf } from './family-access.service';
import { relationOf } from './relationship.service';
import { status } from '../utils/http-error.util';

/**
 * Choices that still apply. A parent's choices for a child under 13 lapse once the child turns 13,
 * and the teen defaults (or the teen's own choices) take over.
 */
async function storedChoices(sharerId: string, band: AgeBand) {
  return db
    .select()
    .from(sharingPolicies)
    .where(
      and(
        eq(sharingPolicies.sharerId, sharerId),
        band === 'under13' ? undefined : eq(sharingPolicies.updatedBy, sharerId),
      ),
    );
}

/** How `viewerId`'s request for `sharerId`'s `category` is answered: `auto`, `approval` or `off`. */
export async function accessFor(
  viewerId: string,
  sharerId: string,
  asked: SharingCategory,
): Promise<SharingAccess> {
  if (viewerId === sharerId) return 'auto';
  // An older app asking for time per app gets the App usage answer.
  const category = policyCategory(asked);
  const peers = await familyPeersOf(sharerId);
  if (!peers.some((peer) => peer.userId === viewerId)) return 'off';

  const band = await ageBandOf(sharerId);
  const rule = defaultRule(await relationOf(viewerId, sharerId), band, category);
  if (rule.locked) return rule.access;
  const choices = await storedChoices(sharerId, band);
  const choice = choices.find((c) => c.viewerId === viewerId && c.category === category);
  return choice?.access ?? rule.access;
}

/**
 * The one question the expense list asks: may `viewerId` see `sharerId`'s `category`? Only an `auto`
 * policy counts as visible — `approval` and `off` are not auto-visible (expenses can't prompt).
 */
export async function canView(viewerId: string, sharerId: string, category: SharingCategory) {
  return (await accessFor(viewerId, sharerId, category)) === 'auto';
}

/** `self`, `parent`, or null when `editorId` has no business with `sharerId`'s settings. */
async function editorRole(editorId: string, sharerId: string) {
  if (editorId === sharerId) return 'self' as const;
  return (await relationOf(editorId, sharerId)) === 'parent' ? ('parent' as const) : null;
}

/** Every viewer × category for one sharer, with whether `editorId` may change each row. */
export async function listPolicies(editorId: string, sharerId: string) {
  const role = await editorRole(editorId, sharerId);
  // A parent may read any child's settings; nobody else may read them.
  if (!role) throw status(404, { error: 'No such user' });

  const band = await ageBandOf(sharerId);
  const choices = await storedChoices(sharerId, band);
  const viewers = (await familyPeersOf(sharerId)).filter((peer) => peer.userId !== sharerId);
  const policies = [];
  for (const { userId: viewerId } of viewers) {
    const relation = await relationOf(viewerId, sharerId);
    for (const listed of SHARING_CATEGORIES) {
      // The `appDetail` row mirrors App usage, for an older app answering from this list.
      const category = policyCategory(listed);
      const rule = defaultRule(relation, band, category);
      const choice = choices.find((c) => c.viewerId === viewerId && c.category === category);
      policies.push({
        viewerId,
        relation,
        category: listed,
        access: rule.locked ? rule.access : (choice?.access ?? rule.access),
        locked: rule.locked,
        editable: !rule.locked && mayEdit(role, band),
      });
    }
  }
  return { sharerId, ageBand: band, birthdate: await birthdateOf(sharerId), policies };
}

export async function setPolicy(
  editorId: string,
  sharerId: string,
  asked: { viewerId: string; category: SharingCategory; access: SharingAccess },
) {
  // An older app's "Time per app" switch changes App usage.
  const input = { ...asked, category: policyCategory(asked.category) };
  const role = await editorRole(editorId, sharerId);
  if (!role) throw status(404, { error: 'No such user' });
  const band = await ageBandOf(sharerId);
  if (!mayEdit(role, band)) {
    throw status(403, {
      error:
        role === 'self'
          ? 'Your parents manage your sharing'
          : 'Your child manages their own sharing',
    });
  }

  const peers = await familyPeersOf(sharerId);
  if (input.viewerId === sharerId || !peers.some((peer) => peer.userId === input.viewerId)) {
    throw status(404, { error: 'No such member' });
  }
  // Expenses are server-applied with no request to approve, so only on (auto) or off make sense.
  if (input.category === 'expenses' && input.access === 'approval') {
    throw status(422, { error: 'Expenses can only be on or off' });
  }
  const rule = defaultRule(await relationOf(input.viewerId, sharerId), band, input.category);
  if (rule.locked) {
    throw status(409, { error: 'Battery and last seen always show to a spouse and to parents' });
  }

  await db
    .insert(sharingPolicies)
    .values({ sharerId, ...input, updatedBy: editorId })
    .onConflictDoUpdate({
      target: [sharingPolicies.sharerId, sharingPolicies.viewerId, sharingPolicies.category],
      set: { access: input.access, updatedBy: editorId, updatedAt: new Date() },
    });
}

import { randomInt } from 'node:crypto';
import { and, eq, gt, isNull } from 'drizzle-orm';

import { db } from '../db/client';
import { familyInvites } from '../db/schema';

type FamilyInvite = typeof familyInvites.$inferSelect;
import { status } from '../utils/http-error.util';

// No 0/O, 1/I/L: the code is read aloud and typed by hand.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 10;
export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function newInviteCode(): string {
  return Array.from({ length: CODE_LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
}

/**
 * `email` locks the invite to the Google account with that email. `userId` makes it a claim code
 * for that member (see `claimMember`).
 */
export async function createInvite(
  familyId: string,
  createdBy: string,
  email?: string,
  userId?: string,
) {
  const [invite] = await db
    .insert(familyInvites)
    .values({
      code: newInviteCode(),
      familyId,
      createdBy,
      email: email?.trim().toLowerCase(),
      userId,
      expiresAt: new Date(Date.now() + INVITE_TTL_MS),
    })
    .returning();
  return invite!;
}

/** Codes are stored uppercase and accepted in any case, with spaces and dashes ignored. */
export function normaliseCode(code: string) {
  return code.replace(/[\s-]/g, '').toUpperCase();
}

/** Also a claim code's answer to a Google account that already has its own account here. */
export const INVITE_EMAIL = {
  error: 'This invite is for a different Google account.',
  code: 'invite-email',
};

/**
 * A locked invite is only for the Google account with its email. Thrown before the invite is used
 * up, as 403 so the invite lockouts don't count it.
 */
export function assertInviteEmail(
  invite: { email: string | null },
  email: string | null | undefined,
) {
  if (invite.email && invite.email !== email) throw status(403, INVITE_EMAIL);
}

const INVITE_GONE = {
  used: { error: 'This invite was already used', code: 'invite-used' },
  expired: { error: 'This invite has expired or does not exist', code: 'invite-expired' },
};

/** 404 with a code the app shows: `invite-used`, or `invite-expired` (also for a code never made). */
async function inviteGone(code: string) {
  const [row] = await db
    .select({ usedAt: familyInvites.usedAt })
    .from(familyInvites)
    .where(eq(familyInvites.code, normaliseCode(code)))
    .limit(1);
  return status(404, row?.usedAt ? INVITE_GONE.used : INVITE_GONE.expired);
}

const liveInvite = (code: string) =>
  and(
    eq(familyInvites.code, normaliseCode(code)),
    gt(familyInvites.expiresAt, new Date()),
    isNull(familyInvites.usedAt),
  );

export async function findLiveInvite(code: string) {
  const [invite] = await db.select().from(familyInvites).where(liveInvite(code)).limit(1);
  if (!invite) throw await inviteGone(code);
  return invite;
}

export async function listInvites(familyId: string) {
  return db
    .select()
    .from(familyInvites)
    .where(
      and(
        eq(familyInvites.familyId, familyId),
        gt(familyInvites.expiresAt, new Date()),
        isNull(familyInvites.usedAt),
      ),
    );
}

export async function revokeInvite(familyId: string, code: string) {
  await db
    .delete(familyInvites)
    .where(and(eq(familyInvites.familyId, familyId), eq(familyInvites.code, normaliseCode(code))));
}

/** Single use: the update is the claim, so two people racing for one code cannot both get in. */
export async function consumeInvite(code: string) {
  const [invite] = await db
    .update(familyInvites)
    .set({ usedAt: new Date() })
    .where(liveInvite(code))
    .returning();
  if (!invite) throw await inviteGone(code);
  return invite;
}

/**
 * `POST /invites/:code` for a claim code: sign-in already gave its member the Google account, and
 * they are in the family, so this only spends it. Null for any other invite.
 */
export async function redeemClaim(invite: FamilyInvite, userId: string) {
  if (!invite.userId) return null;
  if (invite.userId !== userId) throw status(403, INVITE_EMAIL);
  await consumeInvite(invite.code);
  return { familyId: invite.familyId, status: 'active' as const };
}

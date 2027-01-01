import { randomBytes } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';

import { db } from '../db/client';
import { devices, users } from '../db/schema';
import { status } from '../utils/http-error.util';
import { toPublicUser } from '../utils/public-user.util';
import { deleteDevices } from './device.service';
import { findOwnerInvite } from './admin/redeem-owner-invite.service';
import { loadSettings } from './center-settings.service';
import { verifyGoogleToken } from './google-token.service';
import { assertInviteEmail, findLiveInvite, INVITE_EMAIL } from './invite.service';
import { createSession, deleteSession } from './session.service';

/** Username and password sign-in is gone: a member joins with Google. The app shows the `error`. */
export const GOOGLE_ONLY = {
  error: 'Sign in with Google to join this family',
  code: 'google-only',
};

/**
 * An invite-only center takes sign-ups only from someone holding a live invite or the owner invite.
 * An invite locked to an email counts only for the Google account with that email.
 */
async function assertMaySignUp(invite: string | undefined, email?: string) {
  if ((await loadSettings()).signup !== 'invite') return;
  if (invite && (await findOwnerInvite(invite))) return;
  const live = invite ? await findLiveInvite(invite).catch(() => null) : null;
  if (live) assertInviteEmail(live, email);
  else
    throw status(403, { error: 'This center is invite only. Open your invite link to sign up.' });
}

/** Consent fields as Google sign-in takes them: apps that send neither are asked at their next update. */
const consent = (input: { adult?: boolean; policyVersion?: string }) => ({
  declaredMinor: input.adult === false,
  ...(input.adult && input.policyVersion
    ? { policyVersion: input.policyVersion, policyAcceptedAt: new Date() }
    : {}),
});

type VerifiedGoogle = Awaited<ReturnType<typeof verifyGoogleToken>>;

/**
 * A claim code (`family_invites.user_id`) gives its member, who joined with a password, this Google
 * account. Only while the member has none, so a member who signs in with Google is never moved, and
 * the update itself is the claim. Null when `code` is no live claim code. The code is spent by
 * `POST /invites/:code`, which the app calls next.
 */
async function claimMember(
  code: string,
  google: VerifiedGoogle,
  foundId: string | undefined,
  input: GoogleSignInInput,
) {
  const live = await findLiveInvite(code).catch(() => null);
  if (!live?.userId) return null;
  // This Google account already has its own account here: it can't take over another one.
  if (foundId) {
    if (foundId !== live.userId) throw status(403, INVITE_EMAIL);
    return null;
  }
  const [claimed] = await db
    .update(users)
    .set({
      googleSub: google.sub,
      email: google.email,
      emailVerifiedAt: new Date(),
      ...consent(input),
    })
    .where(and(eq(users.id, live.userId), isNull(users.googleSub)))
    .returning()
    // The email is on another account here: the unique index refuses it.
    .catch(() => {
      throw status(409, EMAIL_TAKEN);
    });
  if (!claimed)
    throw status(409, {
      error: 'This account already signs in with Google. Sign in with that account.',
    });
  return claimed;
}

const EMAIL_TAKEN = { error: 'That Google account’s email is on another account here' };

export type GoogleSignInInput = {
  idToken: string;
  adult?: boolean;
  policyVersion?: string;
  invite?: string;
};

/**
 * `POST /auth/google`: the member with this Google account, or a new one made from the token when
 * the center's sign-up allows it. Found by `sub` only, never by email. A new member gets a random
 * username nobody types or sees; people see the full name.
 */
export async function signInWithGoogle(input: GoogleSignInInput) {
  const google = await verifyGoogleToken(input.idToken);
  const bySub = () =>
    db
      .select()
      .from(users)
      .where(eq(users.googleSub, google.sub))
      .limit(1)
      .then(([row]) => row);
  const found = await bySub();
  const claimed = input.invite ? await claimMember(input.invite, google, found?.id, input) : null;
  const member = found ?? claimed;
  if (member) return { token: await createSession(member.id), user: toPublicUser(member) };

  await assertMaySignUp(input.invite, google.email);
  const [created] = await db
    .insert(users)
    .values({
      username: `g_${randomBytes(9).toString('hex')}`,
      fullName: google.name.trim().slice(0, 124) || 'New member',
      googleSub: google.sub,
      email: google.email,
      emailVerifiedAt: new Date(),
      ...consent(input),
    })
    .onConflictDoNothing()
    .returning();
  // Lost a race with this account's own first sign-in, or the email is on another account here.
  const user = created ?? (await bySub());
  if (!user) throw status(409, EMAIL_TAKEN);
  return { token: await createSession(user.id), user: toPublicUser(user) };
}

/**
 * Signing out removes the device too. Its keys are gone from the phone, so leaving it listed would
 * have everybody keep encrypting messages for a device that can never read them.
 */
export async function signOut(sessionId: string, deviceId: string | null) {
  if (deviceId) await deleteDevices(eq(devices.id, deviceId));
  else await deleteSession(sessionId);
}

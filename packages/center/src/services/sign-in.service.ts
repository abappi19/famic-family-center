import { randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';

import { db } from '../db/client';
import { devices, users } from '../db/schema';
import { status } from '../utils/http-error.util';
import { toPublicUser } from '../utils/public-user.util';
import { deleteDevices } from './device.service';
import { findOwnerInvite } from './admin/redeem-owner-invite.service';
import { loadSettings } from './center-settings.service';
import { verifyGoogleToken } from './google-token.service';
import { assertInviteEmail, findLiveInvite } from './invite.service';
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
  if (found) return { token: await createSession(found.id), user: toPublicUser(found) };

  await assertMaySignUp(input.invite, google.email);
  const [created] = await db
    .insert(users)
    .values({
      username: `g_${randomBytes(9).toString('hex')}`,
      fullName: google.name.trim().slice(0, 124) || 'New member',
      // Not a valid hash: a Google member has no password.
      passwordHash: '!',
      googleSub: google.sub,
      email: google.email,
      emailVerifiedAt: new Date(),
      ...consent(input),
    })
    .onConflictDoNothing()
    .returning();
  // Lost a race with this account's own first sign-in, or the email is on another account here.
  const user = created ?? (await bySub());
  if (!user) throw status(409, { error: 'That Google account’s email is on another account here' });
  return { token: await createSession(user.id), user: toPublicUser(user) };
}

const GOOGLE_TAKEN = { error: 'That Google account is already on another account here' };

/**
 * `PUT /me/google`: links a Google account to the signed-in member, so an existing password account
 * can sign in with Google. A 409 never says which account holds it. No unlink: Google is about to
 * be the only way in.
 */
export async function linkGoogle(userId: string, idToken: string) {
  const google = await verifyGoogleToken(idToken);
  const [me] = await db
    .select({ googleSub: users.googleSub })
    .from(users)
    .where(eq(users.id, userId));
  if (me?.googleSub && me.googleSub !== google.sub)
    throw status(409, { error: 'This account is already linked to another Google account' });
  const [updated] = await db
    .update(users)
    .set({ googleSub: google.sub, email: google.email, emailVerifiedAt: new Date() })
    .where(eq(users.id, userId))
    .returning()
    // The sub or the email on another account: the unique indexes refuse it.
    .catch(() => {
      throw status(409, GOOGLE_TAKEN);
    });
  return { user: toPublicUser(updated!) };
}

/**
 * Signing out removes the device too. Its keys are gone from the phone, so leaving it listed would
 * have everybody keep encrypting messages for a device that can never read them.
 */
export async function signOut(sessionId: string, deviceId: string | null) {
  if (deviceId) await deleteDevices(eq(devices.id, deviceId));
  else await deleteSession(sessionId);
}

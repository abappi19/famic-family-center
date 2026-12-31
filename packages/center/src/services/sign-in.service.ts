import { eq } from 'drizzle-orm';

import { db } from '../db/client';
import { devices, users } from '../db/schema';
import { status } from '../utils/http-error.util';
import { toPublicUser } from '../utils/public-user.util';
import { deleteDevices } from './device.service';
import { findOwnerInvite } from './admin/redeem-owner-invite.service';
import { loadSettings } from './center-settings.service';
import { findLiveInvite } from './invite.service';
import { burnPasswordCheck, hashPassword, verifyPassword } from './password.service';
import { createSession, deleteSession } from './session.service';

export type SignUpInput = {
  username: string;
  fullName: string;
  password: string;
  adult?: boolean;
  policyVersion?: string;
  invite?: string;
};

/** An invite-only center takes sign-ups only from someone holding a live invite or the owner invite. */
async function assertMaySignUp(invite: string | undefined) {
  if ((await loadSettings()).signup !== 'invite') return;
  const held =
    invite && ((await findOwnerInvite(invite)) || (await findLiveInvite(invite).catch(() => null)));
  if (!held)
    throw status(403, { error: 'This center is invite only. Open your invite link to sign up.' });
}

export async function signUp(input: SignUpInput) {
  await assertMaySignUp(input.invite);
  const [user] = await db
    .insert(users)
    .values({
      username: input.username.toLowerCase(),
      fullName: input.fullName.trim(),
      passwordHash: await hashPassword(input.password),
      // Old apps send neither field: they keep working and are asked to agree at their next update.
      declaredMinor: input.adult === false,
      ...(input.adult && input.policyVersion
        ? { policyVersion: input.policyVersion, policyAcceptedAt: new Date() }
        : {}),
    })
    .onConflictDoNothing({ target: users.username })
    .returning();

  if (!user) throw status(409, { error: 'That username is taken' });

  return { token: await createSession(user.id), user: toPublicUser(user) };
}

export async function logIn(username: string, password: string) {
  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.username, username.toLowerCase()))
    .limit(1);

  // One message for both cases, so the answer does not say which usernames exist.
  if (!user) await burnPasswordCheck(password);
  if (!user || !(await verifyPassword(password, user.passwordHash))) {
    throw status(401, { error: 'Wrong username or password' });
  }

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

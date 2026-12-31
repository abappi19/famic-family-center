import { randomBytes } from 'node:crypto';
import { and, eq, inArray, isNull, or } from 'drizzle-orm';

import { db } from '../db/client';
import {
  backupKeys,
  birthdates,
  devices,
  expenseShares,
  expenses,
  families,
  familyMembers,
  relationships,
  sessions,
  sharingPolicies,
  todoLists,
  todos,
  users,
} from '../db/schema';
import { removeAvatar } from './avatar.service';
import { ageBandOf } from './birthdate.service';
import { closeDeviceSockets } from './delivery.service';
import { memberCount } from './family.service';
import { verifyGoogleToken } from './google-token.service';
import { verifyPassword } from './password.service';
import { HttpError, status } from '../utils/http-error.util';

export const FORMER_MEMBER = 'Former member';

/**
 * Deletes what identifies the person and keeps the rows other members rely on. The user row stays
 * as a tombstone so shared expenses and family todos keep their references and read "Former
 * member". Because the row stays, nothing cascades, so everything personal is deleted by hand here:
 * devices (and with them sessions, prekeys and pending envelopes), personal todo lists, the
 * birthdate, the backup key, relationships and sharing choices.
 *
 * An owner of a family others are still in must hand it over first. A family they are alone in is
 * deleted with them.
 */
export async function deleteAccount(userId: string) {
  const owned = await db.select().from(families).where(eq(families.createdBy, userId));
  for (const family of owned) {
    if ((await memberCount(family.id)) > 1) {
      throw status(409, { error: `Hand over ${family.name} to another member first` });
    }
  }

  // Before the tombstone, while the family can still be told the face changed.
  await removeAvatar(userId);
  const gone = await db.select({ id: devices.id }).from(devices).where(eq(devices.userId, userId));
  await db.transaction(async (tx) => {
    if (owned.length) {
      await tx.delete(families).where(
        inArray(
          families.id,
          owned.map((family) => family.id),
        ),
      );
    }
    await tx.delete(familyMembers).where(eq(familyMembers.userId, userId));
    await tx.delete(devices).where(eq(devices.userId, userId));
    await tx.delete(sessions).where(eq(sessions.userId, userId));
    await tx.delete(todoLists).where(eq(todoLists.ownerId, userId));
    await tx.delete(birthdates).where(eq(birthdates.userId, userId));
    await tx.delete(backupKeys).where(eq(backupKeys.userId, userId));
    await tx
      .delete(relationships)
      .where(or(eq(relationships.userId, userId), eq(relationships.otherId, userId)));
    await tx
      .delete(sharingPolicies)
      .where(or(eq(sharingPolicies.sharerId, userId), eq(sharingPolicies.viewerId, userId)));
    await tx
      .update(users)
      .set({
        username: `deleted_${randomBytes(8).toString('hex')}`,
        fullName: FORMER_MEMBER,
        avatar: 0,
        phone: null,
        phoneVerifiedAt: null,
        googleSub: null,
        email: null,
        emailVerifiedAt: null,
        // Not a valid hash, so nothing can ever sign in as this row.
        passwordHash: '!',
      })
      .where(eq(users.id, userId));
  });
  for (const { id } of gone) closeDeviceSockets(id);
}

/**
 * `DELETE /me`: asks for the password again, or a fresh Google ID token from the member's own Google
 * account, so a stolen unlocked phone can't delete in one tap. A Google member has no password, so
 * only the token works for them.
 */
export async function deleteOwnAccount(
  userId: string,
  proof: { password?: string; idToken?: string },
) {
  // Like leaving the family: a parent removes a child under 13.
  if ((await ageBandOf(userId)) === 'under13')
    throw status(403, { error: 'Ask a parent to remove you' });
  const [row] = await db.select().from(users).where(eq(users.id, userId));
  if (proof.idToken) {
    // 403, not 401, for a bad token too: clients treat 401 as a dead session and sign out.
    const google = await verifyGoogleToken(proof.idToken).catch((error: unknown) => {
      throw error instanceof HttpError && error.status === 401
        ? status(403, { error: 'That Google sign-in did not check out. Try again.' })
        : error;
    });
    if (!row!.googleSub || google.sub !== row!.googleSub)
      throw status(403, { error: 'That’s not the Google account on this account' });
  } else if (!(await verifyPassword(proof.password ?? '', row!.passwordHash))) {
    // 403, not 401: clients treat 401 as a dead session and sign out.
    throw status(403, { error: 'Wrong password' });
  }
  await deleteAccount(userId);
}

/** Everything the server holds about one person that is theirs to take away, as plain JSON. */
export async function exportAccount(userId: string) {
  const [user] = await db
    .select({
      id: users.id,
      username: users.username,
      fullName: users.fullName,
      avatar: users.avatar,
      avatarHash: users.avatarHash,
      phone: users.phone,
      phoneVerifiedAt: users.phoneVerifiedAt,
      email: users.email,
      emailVerifiedAt: users.emailVerifiedAt,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(eq(users.id, userId));

  const memberships = await db
    .select({
      id: families.id,
      name: families.name,
      currency: families.currency,
      role: familyMembers.role,
    })
    .from(familyMembers)
    .innerJoin(families, eq(families.id, familyMembers.familyId))
    .where(eq(familyMembers.userId, userId));

  const sharedWithMe = db
    .select({ id: expenseShares.expenseId })
    .from(expenseShares)
    .where(eq(expenseShares.userId, userId));
  const myExpenses = await db
    .select()
    .from(expenses)
    .where(
      or(
        eq(expenses.paidBy, userId),
        eq(expenses.createdBy, userId),
        inArray(expenses.id, sharedWithMe),
      ),
    );

  const visibleLists = db
    .select({ id: todoLists.id })
    .from(todoLists)
    .where(
      and(
        inArray(
          todoLists.familyId,
          memberships.map((family) => family.id),
        ),
        or(isNull(todoLists.ownerId), eq(todoLists.ownerId, userId)),
      ),
    );
  const myTodos = await db
    .select()
    .from(todos)
    .where(
      and(
        inArray(todos.listId, visibleLists),
        or(eq(todos.createdBy, userId), eq(todos.assigneeId, userId)),
      ),
    );

  const personalLists = await db.select().from(todoLists).where(eq(todoLists.ownerId, userId));
  const [birthdate] = await db
    .select({ birthdate: birthdates.birthdate })
    .from(birthdates)
    .where(eq(birthdates.userId, userId));
  const myRelationships = await db
    .select()
    .from(relationships)
    .where(eq(relationships.userId, userId));
  const mySharing = await db
    .select()
    .from(sharingPolicies)
    .where(eq(sharingPolicies.sharerId, userId));

  return {
    exportedAt: new Date().toISOString(),
    user,
    families: memberships,
    expenses: myExpenses,
    todoLists: personalLists,
    todos: myTodos,
    birthdate: birthdate?.birthdate ?? null,
    relationships: myRelationships,
    sharing: mySharing,
  };
}

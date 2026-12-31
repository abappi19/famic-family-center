import { and, eq, ne } from 'drizzle-orm';

import { db } from '../db/client';
import { users } from '../db/schema';
import { status } from '../utils/http-error.util';
import { verifyPhoneToken } from './firebase-token.service';

const TAKEN = { error: 'That number is already verified on another Famic account' };

/**
 * Phone verification. Sign-in stays username and password: this only marks the profile verified,
 * once Firebase Phone Auth proved the phone received an SMS on the number.
 */
export async function verifyPhone(userId: string, idToken: string) {
  const phone = await verifyPhoneToken(idToken);
  const [other] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.phone, phone), ne(users.id, userId)));
  if (other) throw status(409, TAKEN);
  const [updated] = await db
    .update(users)
    .set({ phone, phoneVerifiedAt: new Date() })
    .where(eq(users.id, userId))
    .returning({ phone: users.phone, phoneVerifiedAt: users.phoneVerifiedAt })
    // Two accounts racing for one number: the unique index lets only one win.
    .catch(() => {
      throw status(409, TAKEN);
    });
  return updated!;
}

export async function clearPhone(userId: string) {
  await db.update(users).set({ phone: null, phoneVerifiedAt: null }).where(eq(users.id, userId));
}

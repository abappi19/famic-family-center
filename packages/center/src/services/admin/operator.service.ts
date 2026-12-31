import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { and, eq, gt, lt } from 'drizzle-orm';

import { env } from '../../config/env.service';
import { db } from '../../db/client';
import { centerOperator, families, operatorSessions } from '../../db/schema';
import { burnPasswordCheck, hashPassword, verifyPassword } from '../password.service';
import { status } from '../../utils/http-error.util';

export const OPERATOR_SESSION_MS = 12 * 60 * 60_000;

const sha256 = (value: string) => createHash('sha256').update(value).digest();

/** Equal-length digests, so the compare takes the same time whatever was sent. */
const sameSecret = (a: string, b: string) => timingSafeEqual(sha256(a), sha256(b));

/** Claimed means the family has an owner. False on a database that setup hasn't migrated yet (no table). */
export async function isClaimed() {
  try {
    const [row] = await db.select({ id: families.id }).from(families).limit(1);
    return Boolean(row);
  } catch (error) {
    if ((error as { cause?: { code?: string } }).cause?.code === '42P01') return false;
    throw error;
  }
}

/**
 * The one-time setup token is the `FAMIC_SETUP_TOKEN` secret the deploy CLI generated. It is spent by
 * claiming: once an operator row exists, no token opens setup or claim again.
 */
export async function checkSetupToken(setupToken: string) {
  verifySetupToken(setupToken);
  if (await isClaimed()) throw status(409, { error: 'This center is already claimed' });
}

/** The token alone, without the claimed check: the deploy CLI's owner invite uses it. */
export function verifySetupToken(setupToken: string) {
  const expected = env.setupToken;
  if (!expected) throw status(403, { error: 'This center has no setup token' });
  if (!sameSecret(setupToken, expected)) throw status(401, { error: 'Wrong setup token' });
}

export async function claimCenter(setupToken: string, operatorPassword: string) {
  await checkSetupToken(setupToken);
  const [row] = await db
    .insert(centerOperator)
    .values({ id: 1, passwordHash: await hashPassword(operatorPassword) })
    .onConflictDoNothing()
    .returning({ id: centerOperator.id });
  // Two claims raced past the check; the first insert won.
  if (!row) throw status(409, { error: 'This center is already claimed' });
  return createOperatorSession();
}

export async function checkOperatorPassword(password: string) {
  const [row] = await db.select().from(centerOperator).limit(1);
  if (!row) await burnPasswordCheck(password);
  return Boolean(row && (await verifyPassword(password, row.passwordHash)));
}

/** An opaque random token; only its hash is stored. */
export async function createOperatorSession(now = Date.now()) {
  const operatorToken = randomBytes(32).toString('base64url');
  const expiresAt = now + OPERATOR_SESSION_MS;
  await db.delete(operatorSessions).where(lt(operatorSessions.expiresAt, new Date(now)));
  await db.insert(operatorSessions).values({
    tokenHash: sha256(operatorToken).toString('hex'),
    expiresAt: new Date(expiresAt),
  });
  return { operatorToken, expiresAt };
}

export async function operatorSessionIsLive(token: string, now = Date.now()) {
  const [row] = await db
    .select({ expiresAt: operatorSessions.expiresAt })
    .from(operatorSessions)
    .where(
      and(
        eq(operatorSessions.tokenHash, sha256(token).toString('hex')),
        gt(operatorSessions.expiresAt, new Date(now)),
      ),
    )
    .limit(1);
  return Boolean(row);
}

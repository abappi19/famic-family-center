import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt, isNotNull, lt, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import { db } from '../db/client';
import { accessNotices, devices, sessions, users } from '../db/schema';
import { status } from '../utils/http-error.util';
import { type PublicUser, toPublicUser } from '../utils/public-user.util';

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** Returns the bearer token. Only its hash is stored. `parentDeviceId` is the phone that linked it. */
export async function createSession(userId: string, parentDeviceId?: string): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await db.insert(sessions).values({ userId, parentDeviceId, tokenHash: hashToken(token) });
  return token;
}

/**
 * A session must register a device within this long. Until it does it is in no device list and
 * no family sees it, so one left over from a phished link or a client that never finished does
 * not stay signed in.
 */
export const DEVICELESS_SESSION_TTL_MS = 10 * 60_000;

const device = alias(devices, 'device');
const parent = alias(devices, 'parent');

export async function findSession(token: string, now = Date.now()) {
  const [row] = await db
    .select({
      session: sessions,
      user: users,
      platform: device.platform,
      deviceLastSeenAt: device.lastSeenAt,
      parentLastSeenAt: parent.lastSeenAt,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .leftJoin(device, eq(device.id, sessions.deviceId))
    .leftJoin(parent, eq(parent.id, sessions.parentDeviceId))
    .where(
      and(
        eq(sessions.tokenHash, hashToken(token)),
        or(
          isNotNull(sessions.deviceId),
          gt(sessions.createdAt, new Date(now - DEVICELESS_SESSION_TTL_MS)),
        ),
      ),
    )
    .limit(1);
  return row ?? null;
}

const ENDED_ERRORS = {
  removed: 'You were removed from this family.',
  left: 'You left this family.',
  family_deleted: 'This family was deleted.',
  rejected: 'Sign in again',
} as const;

/** Why this token's session ended, if it ended by leaving a family. */
async function endedReason(token: string) {
  const [notice] = await db
    .select({ reason: accessNotices.reason })
    .from(accessNotices)
    .where(sql`${hashToken(token)} = any(${accessNotices.tokenHashes})`);
  return notice && notice.reason !== 'rejected' ? notice.reason : null;
}

/** A browser with no word from its phone for this long is signed out until it is scanned again. */
export const PARENT_STALE_MS = 14 * 24 * 60 * 60_000;

export const COMPANION_ERRORS = {
  'phone-disconnected': 'Your phone was disconnected. Scan again with your phone to reconnect.',
  'phone-inactive': 'Open Famic on your phone to keep this browser linked.',
} as const;

/**
 * The web client is a companion of the phone that linked it: the phone holds the history and the
 * backup, since the server deletes a message once delivered. A web session whose phone is gone
 * (removed, signed out, never linked) or has not been seen for two weeks is refused.
 */
export function companionProblem(
  found: NonNullable<Awaited<ReturnType<typeof findSession>>>,
  now = Date.now(),
): keyof typeof COMPANION_ERRORS | null {
  if (found.platform !== 'web') return null;
  if (!found.parentLastSeenAt) return 'phone-disconnected';
  if (found.parentLastSeenAt.getTime() < now - PARENT_STALE_MS) return 'phone-inactive';
  return null;
}

export async function deleteSession(sessionId: string) {
  await db.delete(sessions).where(eq(sessions.id, sessionId));
}

const LAST_SEEN_STALE_MS = 5 * 60_000;

/** Who a request is, from its bearer token: what every authenticated route reads. */
export type Auth = { user: PublicUser; sessionId: string; deviceId: string | null };

/**
 * How long a read (`GET`) may reuse the session this process last read for its token. The trade,
 * the user's call: a session revoked through another process still reads for up to this long.
 */
export const SESSION_CACHE_MS = 30_000;
type Found = NonNullable<Awaited<ReturnType<typeof findSession>>>;
const cache = new Map<string, { found: Found; at: number }>();

/** Drops every copy this process holds for a person, so a revoked session stops reading at once. */
export function forgetCachedSessions(userId: string) {
  for (const [key, hit] of cache) if (hit.found.user.id === userId) cache.delete(key);
}

/** Reads the session, or reuses this process's copy when `cached` and it is fresh. */
async function sessionFor(token: string, cached: boolean, now = Date.now()) {
  const key = hashToken(token);
  const hit = cache.get(key);
  if (cached && hit && now - hit.at < SESSION_CACHE_MS) return hit.found;
  const found = await findSession(token, now);
  if (!found) return cache.delete(key) && null;
  if (!cached) {
    // A write may change the person or their sessions (sign-out, a removed device, a new name):
    // every copy of theirs here is dropped, so the next read sees the change.
    for (const [k, v] of cache) if (v.found.user.id === found.user.id) cache.delete(k);
    return found;
  }
  // ponytail: cleared when full rather than evicting the oldest; a process sees few tokens.
  if (cache.size >= 1000) cache.clear();
  cache.set(key, { found, at: now });
  return found;
}

/**
 * The session behind a bearer token, or 401 with the bodies the app knows. Costs one query, or none
 * for a read (`cached`) within `SESSION_CACHE_MS` of the last: "last active" in the device list is
 * written only once the value read is stale, and the WHERE still guards two requests racing the
 * same minute.
 */
export async function authenticate(
  token: string | undefined,
  { cached = false }: { cached?: boolean } = {},
): Promise<Auth> {
  const found = token ? await sessionFor(token, cached) : null;
  if (!found) {
    // A session ended by leaving the family says why, in `code`.
    const code = token ? await endedReason(token) : null;
    throw status(401, {
      error: code ? ENDED_ERRORS[code] : 'Sign in again',
      ...(code && { code }),
    });
  }
  const code = companionProblem(found);
  if (code) throw status(401, { error: COMPANION_ERRORS[code], code });

  const { deviceId } = found.session;
  if (deviceId && Date.now() - (found.deviceLastSeenAt?.getTime() ?? 0) > LAST_SEEN_STALE_MS) {
    found.deviceLastSeenAt = new Date();
    void db
      .update(devices)
      .set({ lastSeenAt: sql`now()` })
      .where(
        and(eq(devices.id, deviceId), lt(devices.lastSeenAt, sql`now() - interval '5 minutes'`)),
      )
      .catch(() => {});
  }
  return { user: toPublicUser(found.user), sessionId: found.session.id, deviceId };
}

/** The token from an `authorization: Bearer <token>` header. */
export const bearerToken = (header: string | null | undefined) =>
  header?.replace(/^Bearer /i, '') || undefined;

import { randomBytes } from 'node:crypto';

import { sealTo } from '@famic/crypto';
import { and, eq, lte } from 'drizzle-orm';

import { db } from '../db/client';
import { linkRequests } from '../db/schema';
import type { PublicUser } from '../utils/public-user.util';
import { MINUTE } from './rate-limit.service';
import { createSession } from './session.service';
import { status } from '../utils/http-error.util';

export const LINK_TTL_MS = 2 * MINUTE;

type LinkRequest = typeof linkRequests.$inferSelect;

/** Requests live two minutes in the `link_requests` table; expired ones go when the next is made. */
export async function createLinkRequest(
  input: Pick<LinkRequest, 'publicKey' | 'name' | 'platform'>,
  now = Date.now(),
) {
  await db.delete(linkRequests).where(lte(linkRequests.expiresAt, new Date(now)));
  const id = randomBytes(16).toString('base64url');
  const expiresAt = new Date(now + LINK_TTL_MS);
  await db.insert(linkRequests).values({ ...input, id, createdAt: new Date(now), expiresAt });
  return { id, expiresAt: expiresAt.toISOString() };
}

export async function findLinkRequest(id: string, now = Date.now()) {
  const [request] = await db.select().from(linkRequests).where(eq(linkRequests.id, id));
  if (!request || request.expiresAt.getTime() <= now)
    throw status(404, { error: 'This code has expired' });
  return request;
}

// Under the app client's 10 s fetch timeout and Bun's 10 s idle timeout.
export const LONG_POLL_MS = 8_000;

/**
 * Long poll: returns the request as soon as it is approved, or after `timeoutMs` still pending, so
 * a waiting browser makes one request per ~8 s instead of one per 2 s. Throws 404 once it expires.
 *
 * ponytail: re-reads the row every 500 ms rather than keeping a waiter list.
 */
export async function waitForLinkRequest(id: string, timeoutMs = LONG_POLL_MS) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const request = await findLinkRequest(id);
    if (request.sealed || Date.now() >= deadline) return request;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

// Bun closes a connection idle for 10 s, so the heartbeat has to come sooner than that.
const HEARTBEAT_MS = 5_000;

/**
 * Server-sent events for the web client, which has no session to use the socket: `approved` with
 * the sealed box the moment it is ready, `expired` if the code lapses first, a `ping` comment
 * every few seconds in between. The stream ends after either.
 */
export function linkRequestEvents(id: string): ReadableStream<Uint8Array> {
  async function* events() {
    let sinceBeat = 0;
    for (;;) {
      let request: LinkRequest;
      try {
        request = await findLinkRequest(id);
      } catch {
        yield 'event: expired\ndata: {}\n\n';
        return;
      }
      if (request.sealed) {
        yield `event: approved\ndata: ${JSON.stringify({ sealed: request.sealed })}\n\n`;
        return;
      }
      if (sinceBeat >= HEARTBEAT_MS) {
        sinceBeat = 0;
        yield ': ping\n\n';
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
      sinceBeat += 500;
    }
  }
  const stream = events();
  const encoder = new TextEncoder();
  return new ReadableStream({
    async pull(controller) {
      const { value, done } = await stream.next();
      if (done) controller.close();
      else controller.enqueue(encoder.encode(value));
    },
    cancel: () => void stream.return(undefined),
  });
}

/**
 * Single use: the first approval wins and any later one gets 409. The new session has no device
 * yet; the linked client registers its own keys with it. It remembers the approving phone as its
 * parent, which a web session needs to stay signed in (`companionProblem`).
 */
export async function approveLinkRequest(
  id: string,
  publicKey: string,
  user: PublicUser,
  parentDeviceId: string,
  now = Date.now(),
) {
  const request = await findLinkRequest(id, now);
  if (request.publicKey !== publicKey) throw status(404, { error: 'This code has expired' });
  const byId = eq(linkRequests.id, id);
  const [claimed] = await db
    .update(linkRequests)
    .set({ approved: true })
    .where(and(byId, eq(linkRequests.approved, false)))
    .returning({ id: linkRequests.id });
  if (!claimed) throw status(409, { error: 'This code was already used' });

  const token = await createSession(user.id, parentDeviceId).catch(async (error: unknown) => {
    // Nothing was issued, so the code is still good for another try.
    await db.update(linkRequests).set({ approved: false }).where(byId);
    throw error;
  });
  await db
    .update(linkRequests)
    .set({
      sealed: sealTo(publicKey, JSON.stringify({ token, user }), id),
      // Fresh window to pick it up, so an approval in the last second still arrives.
      expiresAt: new Date(now + LINK_TTL_MS),
    })
    .where(byId);
}

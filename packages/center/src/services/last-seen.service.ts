import { familyPeersOf } from './family-access.service';

export type PresenceState = 'active' | 'away' | 'hidden';

/**
 * "Online" and "last seen", from what open sockets say and kept in memory only: a restart forgets
 * every last-seen time, which is the point. Only someone who shares counts, and only someone who
 * shares may ask, so the switch works both ways like read receipts.
 */
const sharing = new Map<object, string>();
/** How many of a user's sockets are in `sharing`. */
const activeCount = new Map<string, number>();
const lastSeen = new Map<string, number>();

function release(socket: object): string | undefined {
  const userId = sharing.get(socket);
  if (!userId) return undefined;
  sharing.delete(socket);
  const left = (activeCount.get(userId) ?? 1) - 1;
  if (left > 0) activeCount.set(userId, left);
  else activeCount.delete(userId);
  return userId;
}

/**
 * What a socket says about its app, after it authenticates and whenever it changes: `active` (open
 * and in front), `away` (in the background, so the last-seen clock starts) or `hidden` (the person
 * turned the switch off, which also forgets their last-seen time).
 */
export function notePresence(socket: object, userId: string, state: PresenceState) {
  if (state === 'active') {
    if (sharing.has(socket)) return;
    sharing.set(socket, userId);
    activeCount.set(userId, (activeCount.get(userId) ?? 0) + 1);
    return;
  }
  if (state === 'away') {
    dropSocket(socket);
    return;
  }
  release(socket);
  if (!activeCount.has(userId)) lastSeen.delete(userId);
}

/** A socket that closed or went to the background. */
export function dropSocket(socket: object, now = Date.now()) {
  const userId = release(socket);
  if (userId && !activeCount.has(userId)) lastSeen.set(userId, now);
}

/**
 * For each family member asked about: 0 while they have the app open, when they last did, or null
 * when they don't share (so the asker forgets an old answer). Nothing for an asker who doesn't share.
 */
export async function lastSeenFor(
  asker: { socket: object; userId: string },
  userIds: string[],
): Promise<Record<string, number | null>> {
  // Asking happens with the app in front, so an asker who shares is in the map.
  if (!sharing.has(asker.socket)) return {};
  const peers = new Set((await familyPeersOf(asker.userId)).map((peer) => peer.userId));
  const seen: Record<string, number | null> = {};
  for (const id of userIds) {
    if (peers.has(id)) seen[id] = activeCount.has(id) ? 0 : (lastSeen.get(id) ?? null);
  }
  return seen;
}

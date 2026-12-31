import { inArray } from 'drizzle-orm';

import { db } from '../db/client';
import { devices } from '../db/schema';
import { publishHint } from './delivery.service';
import { familyPeersOf } from './family-access.service';
import { checkBudget } from './rate-limit.service';

type Sender = { userId: string; deviceId: string };
type Hint =
  | { type: 'typing'; conversationId: string }
  | { type: 'viewing'; conversationId: string; on: boolean };

/**
 * A live hint ("typing", "has this chat open"), passed straight to the open sockets of the people
 * named, if they share a family with the sender. Never stored and never pushed. Past the rate it is
 * dropped quietly: a missed hint is harmless, and the next one corrects it.
 */
async function relayHint(sender: Sender, userIds: string[], hint: Hint) {
  try {
    await checkBudget(hint.type, sender.deviceId);
  } catch {
    return;
  }
  const peers = new Set((await familyPeersOf(sender.userId)).map((peer) => peer.userId));
  const to = userIds.filter((id) => id !== sender.userId && peers.has(id));
  if (!to.length) return;
  const rows = await db.select({ id: devices.id }).from(devices).where(inArray(devices.userId, to));
  const { type, ...rest } = hint;
  publishHint(
    rows.map((row) => row.id),
    { type, userId: sender.userId, ...rest },
  );
}

export function relayTyping(sender: Sender, conversationId: string, userIds: string[]) {
  return relayHint(sender, userIds, { type: 'typing', conversationId });
}

/** Says only "this person has this chat open" (`on`) or "not any more"; the app expires it too. */
export function relayViewing(
  sender: Sender,
  conversationId: string,
  userIds: string[],
  on: boolean,
) {
  return relayHint(sender, userIds, { type: 'viewing', conversationId, on });
}

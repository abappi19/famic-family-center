import { hiddenNotificationText, PUSH_HINTS, type PushMode } from '@famic/crypto';
import { eq } from 'drizzle-orm';

import { db } from '../../db/client';
import { users } from '../../db/schema';
import { settingsNow } from '../center-settings.service';

export type Fetch = typeof fetch;

export type FcmMessage = { token: string } & Record<string, unknown>;

/** One envelope batch, as the sender described it. The hint is unchecked input. */
export type PushBatch = {
  senderUserId: string;
  notify: boolean;
  hint?: string;
  family?: boolean;
  /**
   * A silent data push that must reach the device in every mode, even `off` and `hide`: a sharing
   * request can only be answered if the recipient's phone wakes to pull it. Shows nothing itself.
   */
  wake?: boolean;
};

export const knownHint = (hint: string | undefined) =>
  (PUSH_HINTS as readonly string[]).includes(hint ?? '') ? hint : undefined;

export async function senderName(userId: string) {
  const [row] = await db.select({ name: users.fullName }).from(users).where(eq(users.id, userId));
  return row?.name ?? 'Someone in your family';
}

/**
 * The FCM message for one device, or null when it gets none. Show is data only, with no sender,
 * text or conversation: the app pulls, decrypts and shows the notification itself, over a generic
 * notice the phone posts from the data. Hide is a
 * notification the system shows on its own, written here from the sender's name and the hint.
 */
export function pushMessage(
  token: string,
  mode: PushMode,
  batch: PushBatch,
  sender: string,
): FcmMessage | null {
  // A wake push ignores the mode entirely: data only, no notification, so it shows nothing but
  // still pulls the request. Collapses with ordinary envelope pushes so a burst doesn't stack.
  if (batch.wake) {
    return {
      token,
      data: { type: 'envelopes' },
      android: { priority: 'HIGH', collapse_key: 'envelopes' },
    };
  }
  if (mode === 'off') return null;
  if (mode === 'show') {
    if (!batch.notify) return null;
    return {
      token,
      // The title and message make the phone show a generic notice itself, even when the app's
      // background task never runs (a killed app, a slow start). It says no more than hide mode.
      // When the task does run, it replaces this notice (tag `new-message`) with "Sender: text".
      data: {
        type: 'envelopes',
        push: 'hidden',
        title: settingsNow().name,
        message: 'New message',
        tag: 'new-message',
        channelId: 'chat',
      },
      android: { priority: 'HIGH', collapse_key: 'envelopes' },
    };
  }
  const hint = knownHint(batch.hint);
  // An old client sends no hint; its receipts and control messages are the ones with notify off.
  if (!hint && !batch.notify) return null;
  const text = hiddenNotificationText(sender, hint, !!batch.family);
  if (!text) return null;
  // One notification per sender and chat, replaced by the next, so a burst does not stack.
  const tag = `${batch.senderUserId}:${batch.family ? 'family' : 'direct'}`;
  return {
    token,
    notification: text,
    data: { type: 'envelopes', push: 'hidden' },
    android: {
      priority: 'HIGH',
      collapse_key: tag,
      notification: { tag, channel_id: 'chat' },
    },
  };
}

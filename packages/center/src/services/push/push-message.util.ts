import { PUSH_HINTS, type PushMode } from '@famic/crypto';

/** One envelope batch, as the sender described it. The hint is unchecked input. */
export type PushBatch = {
  senderUserId: string;
  notify: boolean;
  hint?: string;
  family?: boolean;
  /**
   * Must reach the device in every mode, even `off` and `hide`: a sharing request or a call can only
   * be answered if the recipient's phone wakes to pull it.
   */
  wake?: boolean;
};

/** A family event the server knows about itself (a join request, a member leaving), not a message. */
export type PushNotice = {
  title: string;
  body: string;
  /** Replaces an earlier notice with the same tag, so repeats do not stack. */
  tag: string;
  familyId: string;
};

export const knownHint = (hint: string | undefined) =>
  (PUSH_HINTS as readonly string[]).includes(hint ?? '') ? hint : undefined;

/** Hints that never show a notification, so they never wake a device in hide mode. */
const QUIET_HINTS = ['edit', 'delete', 'receipt'];

/**
 * Whether a device in this mode gets a wake for this batch. A wake carries nothing: the app pulls
 * the batch and shows the notification itself, in its own mode. Show wakes for batches the sender
 * marked `notify`; hide also for a hint that says something worth seeing (a reaction).
 */
export function wakes(mode: PushMode, batch: PushBatch): boolean {
  if (batch.wake) return true;
  if (mode === 'off') return false;
  if (mode === 'show') return batch.notify;
  const hint = knownHint(batch.hint);
  // An old client sends no hint; its receipts and control messages are the ones with notify off.
  if (!hint && !batch.notify) return false;
  return !QUIET_HINTS.includes(hint ?? '');
}

import { directConversationId, type PushMode } from '@famic/crypto';

import type { FcmMessage, PushBatch } from './push-message.util';

/** A family event the server knows about itself (a join request, a member leaving), not a message. */
export type PushNotice = {
  title: string;
  body: string;
  /** Replaces an earlier notice with the same tag, so repeats do not stack. */
  tag: string;
  familyId: string;
};

/**
 * The same visible notification in show and hide mode: it names people and the family, never
 * anything they wrote, so there is no content to hide. Off gets nothing.
 */
export function noticeMessage(
  token: string,
  mode: PushMode,
  notice: PushNotice,
): FcmMessage | null {
  if (mode === 'off') return null;
  return {
    token,
    notification: { title: notice.title, body: notice.body },
    data: { type: 'family', familyId: notice.familyId },
    android: {
      priority: 'HIGH',
      collapse_key: notice.tag,
      notification: { tag: notice.tag, channel_id: 'family' },
    },
  };
}

/** The web client: where a tapped browser notification opens. */
const WEB_APP = 'https://famic.axonpack.dev';
/** A browser that stays offline longer than a day doesn't need the stale notice. */
const WEB_TTL = '86400';

/**
 * The same push for a browser, or null when a browser gets none. The service worker (the web app's
 * `public/sw.js`) shows `webpush.notification` unless a Famic tab has focus, so show mode carries
 * the generic "Famic: New message" there and the open tab replaces it with the decrypted text. A
 * push with nothing to show (the sharing wake push, phone only) goes nowhere.
 */
export function webPushMessage(message: FcmMessage | null, path = '/'): FcmMessage | null {
  if (!message) return null;
  const { android, notification, ...rest } = message as FcmMessage & {
    android?: { notification?: { tag?: string } };
    notification?: { title: string; body: string };
    data?: Record<string, string>;
  };
  const shown =
    notification ??
    (rest.data?.title ? { title: rest.data.title, body: rest.data.message ?? '' } : null);
  if (!shown) return null;
  return {
    ...rest,
    webpush: {
      headers: { TTL: WEB_TTL, Urgency: 'high' },
      notification: { ...shown, tag: android?.notification?.tag ?? rest.data?.tag ?? 'famic' },
      fcm_options: { link: `${WEB_APP}${path}` },
    },
  };
}

/**
 * Where a hide-mode message notification opens: the direct chat, which both ends can name. Show
 * mode names no chat, and the family chat's id needs the family, so both open the chat list.
 */
export const chatPath = (mode: PushMode, batch: PushBatch, recipientId: string) =>
  mode === 'hide' && !batch.family
    ? `/chat/${encodeURIComponent(directConversationId(batch.senderUserId, recipientId))}`
    : '/';

/** "silent" or "visible", then the push kind, e.g. `silent wake` or `visible chat`. */
export const pushKind = (message: FcmMessage, kind: string) =>
  `${message.notification || message.webpush || (message.data as { title?: string } | undefined)?.title ? 'visible' : 'silent'} ${kind}`;

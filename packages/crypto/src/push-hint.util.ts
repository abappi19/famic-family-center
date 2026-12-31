import type { ChatPayload } from './payload.util';

/**
 * Sent in the clear next to an envelope batch, so a device in "hide content" mode can get a visible
 * push the server writes itself. It says only what sort of thing was sent, never what it says.
 * Edits, deletes and receipts exist so the server knows to stay quiet.
 */
export const PUSH_HINTS = [
  'message',
  'photo',
  'video',
  'voice',
  'file',
  'gif',
  'location',
  'live-location',
  'poll',
  'contact',
  'reaction',
  'edit',
  'delete',
  'receipt',
] as const;

export type PushHint = (typeof PUSH_HINTS)[number];

/** Off: no push at all. Hide: a visible push with no content. Show: data only, decrypted here. */
export const PUSH_MODES = ['off', 'hide', 'show'] as const;

export type PushMode = (typeof PUSH_MODES)[number];

const MEDIA_HINT = {
  image: 'photo',
  gif: 'gif',
  video: 'video',
  voice: 'voice',
  file: 'file',
} as const satisfies Record<string, PushHint>;

function hintFor(payload: ChatPayload): PushHint | undefined {
  switch (payload.kind) {
    case 'text':
      return 'message';
    case 'attachment':
      return MEDIA_HINT[payload.attachment.media];
    case 'location':
      return payload.location.until ? 'live-location' : 'location';
    case 'poll':
    case 'contact':
    case 'edit':
    case 'delete':
    case 'receipt':
      return payload.kind;
    case 'reaction':
      // Taking a reaction back is not worth a notification.
      return payload.emoji ? 'reaction' : undefined;
    default:
      return undefined;
  }
}

/** The hint and family flag for a payload, or nothing for payloads that are not chat. */
export function pushHintOf(payload: object): { hint: PushHint; family: boolean } | undefined {
  const chat = payload as Partial<ChatPayload>;
  if (typeof chat.kind !== 'string' || typeof chat.conversationId !== 'string') return undefined;
  const hint = hintFor(chat as ChatPayload);
  return hint && { hint, family: chat.conversationId.startsWith('family:') };
}

const VERB: Partial<Record<PushHint, string>> = {
  photo: 'sent a photo',
  video: 'sent a video',
  voice: 'sent a voice message',
  file: 'sent a file',
  gif: 'sent a GIF',
  location: 'shared a location',
  'live-location': 'is sharing their live location',
  poll: 'started a poll',
  contact: 'shared a contact',
  reaction: 'reacted',
};

/**
 * The text of a content-free notification, or null for hints that should not show one. An
 * unknown or missing hint reads as a plain message, which is also what `message` says.
 */
export function hiddenNotificationText(
  sender: string,
  hint: string | undefined,
  family: boolean,
): { title: string; body: string } | null {
  if (hint === 'edit' || hint === 'delete' || hint === 'receipt') return null;
  const verb = hint && Object.hasOwn(VERB, hint) ? VERB[hint as PushHint] : undefined;
  return {
    title: family ? `${sender} (Family)` : sender,
    body: `${sender} ${verb ?? (family ? 'sent a message' : 'sent you a message')}`,
  };
}

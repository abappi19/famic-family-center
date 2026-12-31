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

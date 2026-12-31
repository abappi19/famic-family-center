import { MAX_ATTACHMENT_BYTES } from './attachment.util';
import type { AttachmentRef } from './payload.util';

/**
 * What a family admin can turn off for everyone in the family. The names are the push hints the
 * server already sees next to a batch, so it can enforce them without reading a message.
 */
export const MEDIA_KINDS = [
  'photo',
  'video',
  'voice',
  'file',
  'gif',
  'location',
  'contact',
] as const;

export type MediaKind = (typeof MEDIA_KINDS)[number];

/** The size limits an admin can pick, in MB. The largest is the app's own cap. */
export const MAX_MB_CHOICES = [5, 10, 25] as const;

/** Stored on the family. Anything missing means allowed, and the app's own 25 MB cap. */
export type MediaRules = { off?: MediaKind[]; maxMb?: number };

const PLURAL: Record<MediaKind, string> = {
  photo: 'Photos',
  video: 'Videos',
  voice: 'Voice messages',
  file: 'Files',
  gif: 'GIFs',
  location: 'Locations',
  contact: 'Contacts',
};

/** "video sharing", for the status line an admin's change prints. */
export const MEDIA_NOUN: Record<MediaKind, string> = {
  photo: 'photo',
  video: 'video',
  voice: 'voice message',
  file: 'file',
  gif: 'GIF',
  location: 'location',
  contact: 'contact',
};

export const mediaLabel = (kind: MediaKind) => PLURAL[kind];

/** The rule a push hint falls under, or null for hints no rule covers (text, reactions, …). */
export function mediaKindOfHint(hint: string | undefined): MediaKind | null {
  if (hint === 'live-location') return 'location';
  return (MEDIA_KINDS as readonly string[]).includes(hint ?? '') ? (hint as MediaKind) : null;
}

export const mediaKindOfAttachment = (media: AttachmentRef['media']): MediaKind =>
  media === 'image' ? 'photo' : media;

export const isMediaAllowed = (rules: MediaRules | null | undefined, kind: MediaKind) =>
  !rules?.off?.includes(kind);

export function maxBytesOf(rules: MediaRules | null | undefined): number {
  const mb = rules?.maxMb;
  return mb && mb > 0 ? Math.min(mb * 1024 * 1024, MAX_ATTACHMENT_BYTES) : MAX_ATTACHMENT_BYTES;
}

export const mediaOffMessage = (kind: MediaKind) =>
  `${PLURAL[kind]} are turned off for this family.`;

export function tooLargeMessage(rules: MediaRules | null | undefined): string {
  const mb = maxBytesOf(rules) / (1024 * 1024);
  return mb < MAX_ATTACHMENT_BYTES / (1024 * 1024)
    ? `Files can be up to ${mb} MB in this family.`
    : 'Files can be up to 25 MB.';
}

/** Why an attachment can't be sent under these rules, or null when it can. */
export function attachmentRefusal(
  rules: MediaRules | null | undefined,
  media: AttachmentRef['media'],
  size: number,
): string | null {
  const kind = mediaKindOfAttachment(media);
  if (!isMediaAllowed(rules, kind)) return mediaOffMessage(kind);
  return size > maxBytesOf(rules) ? tooLargeMessage(rules) : null;
}

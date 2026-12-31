import type { InsightCategory } from './insight-category.util';
import type { InsightReadings } from './insight-readings.type';

/**
 * What goes inside the ciphertext. The server sees an opaque string per device; the kind of
 * message, the conversation, the reply target and the receipts are all in here.
 *
 * `id` is the sender's id for this payload, the same on every device it fans out to, so edits,
 * reactions and receipts can point at it.
 */
type Base = { id: string; conversationId: string; sentAt: number; device?: SenderDevice };

/**
 * The device that sent a message, so a reader can tell a phone from a browser (which can't do
 * everything a phone can). Inside the ciphertext, so the server never learns it; older messages
 * have none.
 */
export type SenderDevice = { type: 'phone' | 'web'; name: string };

export type ChatPayload =
  | (Base & { kind: 'text'; body: string; replyTo?: string; preview?: LinkPreview })
  | (Base & { kind: 'reaction'; target: string; emoji: string | null })
  | (Base & { kind: 'edit'; target: string; body: string })
  | (Base & { kind: 'delete'; target: string })
  | (Base & { kind: 'receipt'; targets: string[]; state: 'delivered' | 'read' })
  | (Base & { kind: 'attachment'; attachment: AttachmentRef })
  | (Base & { kind: 'location'; location: Location })
  | (Base & {
      kind: 'location-update';
      target: string;
      lat: number;
      lng: number;
      accuracy?: number;
      /** The sender stopped sharing; `until` becomes this payload's `sentAt`. */
      stop?: boolean;
    })
  | (Base & { kind: 'poll' } & PollContent)
  | (Base & { kind: 'poll-vote'; target: string; options: string[] })
  // `votes` is the final tally as the creator's phone held it; receivers adopt it as is. Absent
  // from an older app's close, which then keeps each phone's own tally.
  | (Base & {
      kind: 'poll-close';
      target: string;
      votes?: Record<string, { at: number; options: string[] }>;
    })
  | (Base & { kind: 'contact' } & ContactContent)
  | (Base & { kind: 'insight-request'; categories: InsightCategory[] })
  // A change to something both sides share (the chat's theme, a relationship), printed in the
  // thread as a centred line. The receiver writes the line itself from `event` and `params`, so a
  // peer can never put words of its own in the thread's voice. Events it doesn't know are ignored.
  | (Base & { kind: 'status'; event: string; params: Record<string, string> })
  // A card for a todo or an expense, which live on the server, not in the message: only its id
  // travels, and each phone draws the card from its own synced copy. `body` is the line shown where
  // that copy is missing (an expense this person may not see) and in the chat list.
  | (Base & { kind: 'ref'; ref: RefTarget; body: string })
  | (Base & {
      kind: 'insight-response';
      /** The `insight-request` this answers; absent when the reading is volunteered unprompted. */
      requestId?: string;
      volunteered?: boolean;
      /** Sent by the member's phone on its own when the battery runs low, to Auto viewers only. */
      alert?: InsightAlert;
      readings: InsightReadings;
    });

export type InsightAlert = 'low-battery';

export type RefTarget = { type: 'todo' | 'expense'; id: string };

/**
 * What the sender's app read from a link, sent inside the encrypted text so receivers never fetch
 * it. `thumb` is a small image as a data URI.
 */
export type LinkPreview = {
  url: string;
  title?: string;
  description?: string;
  siteName?: string;
  thumb?: string;
};

/** A place. `until` makes it a live share: updates are accepted until then. */
export type Location = {
  lat: number;
  lng: number;
  accuracy?: number;
  label?: string;
  until?: number;
};

export type PollContent = {
  question: string;
  options: { id: string; text: string }[];
  multi: boolean;
};

export type ContactContent = { name: string; phones: string[]; emails: string[] };

/**
 * What a receiver needs to fetch and open a file: the server's blob id and the per-file key, which
 * only ever travels inside this ciphertext. `thumbhash` is a ~25-byte preview of a photo.
 */
export type AttachmentRef = {
  id: string;
  key: string;
  sha256: string;
  size: number;
  mime: string;
  name: string;
  media: 'image' | 'gif' | 'video' | 'voice' | 'file';
  width?: number;
  height?: number;
  durationMs?: number;
  thumbhash?: string;
};

/**
 * Lines a device writes into a thread itself, never received: a peer could otherwise forge "safety
 * number changed". `parsePayload` refuses this kind.
 */
export type SystemLine =
  | { kind: 'new-device'; userId: string; deviceId: string }
  | { kind: 'identity-changed'; userId: string; deviceId: string };

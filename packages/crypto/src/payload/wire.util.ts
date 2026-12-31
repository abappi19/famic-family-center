import type { ChatPayload } from './chat-payload.type';
import { LEGACY_CATEGORIES, type InsightCategory } from './insight-category.util';

const isLegacy = (category: string) => LEGACY_CATEGORIES.includes(category as InsightCategory);

/**
 * An older app rejects a whole request or answer that names a category it doesn't know. So on the
 * wire, the newer categories ride in `more` next to the ones every app knows; an older app ignores
 * `more` and answers the rest. With no older category at all, they go in the main list.
 */
function splitWire<T>(all: T[], key: (item: T) => string): { main: T[]; more?: T[] } {
  const main = all.filter((item) => isLegacy(key(item)));
  const more = all.filter((item) => !isLegacy(key(item)));
  return main.length && more.length ? { main, more } : { main: all };
}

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

export const MAX_BODY_LENGTH = 16_000;

/**
 * The app's message ids: Crockford base32, 19 characters now, 26 if they become real ULIDs. A
 * receiver names files after them, so nothing else gets through (no dots, no slashes).
 */
export const isMessageId = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9A-HJKMNP-TV-Z]{19,26}$/.test(value);

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const familyConversationId = (familyId: string) => `family:${familyId}`;

/** The same id on both sides, whichever of the two writes first. */
export const directConversationId = (a: string, b: string) => `direct:${[a, b].sort().join(':')}`;

export function encodePayload(payload: ChatPayload): string {
  if (payload.kind === 'insight-request') {
    const { main, more } = splitWire(payload.categories, (c) => c);
    return JSON.stringify({ ...payload, categories: main, ...(more ? { more } : {}) });
  }
  if (payload.kind === 'insight-response') {
    const { main, more } = splitWire(Object.entries(payload.readings), ([c]) => c);
    return JSON.stringify({
      ...payload,
      readings: Object.fromEntries(main),
      ...(more ? { more: Object.fromEntries(more) } : {}),
    });
  }
  return JSON.stringify(payload);
}

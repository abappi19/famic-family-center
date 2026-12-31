import type { ChatPayload } from './chat-payload.type';
import { isCoordinates, isString, isStringList } from './check.util';
import {
  isAttachmentRef,
  isLinkPreview,
  isLocation,
  isRefTarget,
  isSenderDevice,
  isStatusEvent,
  isStatusParams,
} from './check-content.util';
import { MAX_POLL_OPTIONS, isPoll, isVotes } from './check-poll.util';
import { isReadings } from './check-readings.util';
import { INSIGHT_CATEGORIES, type InsightCategory } from './insight-category.util';
import { MAX_BODY_LENGTH, isMessageId } from './wire.util';

export class InvalidPayloadError extends Error {
  constructor() {
    super('Not a message this version understands');
  }
}

export const UNSUPPORTED_BODY = 'This message needs a newer version of Famic';

/**
 * A payload of a kind this version does not know, as a text line saying so. Anything that points at
 * another message (a reaction, an edit, a receipt) is not a message of its own and gets nothing.
 */
export function asUnsupported(raw: Record<string, unknown>): ChatPayload | null {
  if (typeof raw.kind !== 'string' || 'target' in raw || 'targets' in raw) return null;
  try {
    const { id, conversationId, sentAt } = raw;
    return parsePayload(
      JSON.stringify({ id, conversationId, sentAt, kind: 'text', body: UNSUPPORTED_BODY }),
    );
  } catch {
    return null;
  }
}

/** Decrypted is not the same as trusted: every field is checked before it reaches the database. */
export function parsePayload(text: string): ChatPayload {
  let value: Record<string, unknown>;
  try {
    value = JSON.parse(text);
  } catch {
    throw new InvalidPayloadError();
  }
  if (
    !value ||
    !isMessageId(value.id) ||
    !isString(value.conversationId) ||
    typeof value.sentAt !== 'number' ||
    (value.device !== undefined && !isSenderDevice(value.device))
  ) {
    throw new InvalidPayloadError();
  }

  const ok = (() => {
    switch (value.kind) {
      case 'text':
        return (
          isString(value.body, MAX_BODY_LENGTH) &&
          (value.replyTo === undefined || isString(value.replyTo)) &&
          (value.preview === undefined || isLinkPreview(value.preview))
        );
      case 'reaction':
        return isString(value.target) && (value.emoji === null || isString(value.emoji, 32));
      case 'edit':
        return isString(value.target) && isString(value.body, MAX_BODY_LENGTH);
      case 'delete':
        return isString(value.target);
      case 'receipt':
        return (
          Array.isArray(value.targets) &&
          value.targets.length <= 500 &&
          value.targets.every((target) => isString(target)) &&
          (value.state === 'delivered' || value.state === 'read')
        );
      case 'attachment':
        return isAttachmentRef(value.attachment);
      case 'location':
        return isLocation(value.location);
      case 'location-update':
        return (
          isString(value.target) &&
          isCoordinates(value) &&
          (value.stop === undefined || typeof value.stop === 'boolean')
        );
      case 'poll':
        return isPoll(value);
      case 'poll-vote':
        return isString(value.target) && isStringList(value.options, MAX_POLL_OPTIONS);
      case 'poll-close':
        return isString(value.target) && (value.votes === undefined || isVotes(value.votes));
      case 'contact':
        return (
          isString(value.name, 200) &&
          isStringList(value.phones, 10) &&
          isStringList(value.emails, 10) &&
          (value.phones as string[]).length + (value.emails as string[]).length > 0
        );
      case 'status':
        return isStatusEvent(value.event) && isStatusParams(value.params);
      case 'ref':
        return isRefTarget(value.ref) && isString(value.body, 200);
      case 'insight-request': {
        // The newer categories arrive in `more` (see `encodePayload`); the app sees one list.
        if (value.more !== undefined && !Array.isArray(value.more)) return false;
        if (Array.isArray(value.categories) && Array.isArray(value.more)) {
          value.categories = [...value.categories, ...value.more];
        }
        delete value.more;
        return (
          Array.isArray(value.categories) &&
          value.categories.length > 0 &&
          value.categories.length <= INSIGHT_CATEGORIES.length &&
          value.categories.every((category) =>
            INSIGHT_CATEGORIES.includes(category as InsightCategory),
          ) &&
          new Set(value.categories).size === value.categories.length
        );
      }
      case 'insight-response':
        if (value.more !== undefined) {
          if (!isReadings(value.more)) return false;
          value.readings = { ...(value.readings as object), ...(value.more as object) };
          delete value.more;
        }
        return (
          (value.requestId === undefined || isString(value.requestId)) &&
          (value.volunteered === undefined || typeof value.volunteered === 'boolean') &&
          (value.alert === undefined || value.alert === 'low-battery') &&
          isReadings(value.readings) &&
          Object.keys(value.readings as object).length > 0
        );
      default:
        return false;
    }
  })();

  if (!ok) throw new InvalidPayloadError();
  return value as ChatPayload;
}

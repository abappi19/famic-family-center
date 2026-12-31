import { MAX_ATTACHMENT_BYTES } from '../attachment.util';
import type {
  AttachmentRef,
  LinkPreview,
  Location,
  RefTarget,
  SenderDevice,
} from './chat-payload.type';
import { isCoordinates, isOptionalNumber, isOptionalString, isString } from './check.util';
import { UUID } from './wire.util';

export const MAX_THUMB_CHARS = 150_000;

export function isAttachmentRef(value: unknown): value is AttachmentRef {
  if (!value || typeof value !== 'object') return false;
  const ref = value as Record<string, unknown>;
  return (
    typeof ref.id === 'string' &&
    UUID.test(ref.id) &&
    isString(ref.key, 64) &&
    isString(ref.sha256, 64) &&
    Number.isInteger(ref.size) &&
    (ref.size as number) > 0 &&
    (ref.size as number) <= MAX_ATTACHMENT_BYTES &&
    isString(ref.mime, 100) &&
    isString(ref.name, 255) &&
    (ref.media === 'image' ||
      ref.media === 'gif' ||
      ref.media === 'video' ||
      ref.media === 'voice' ||
      ref.media === 'file') &&
    isOptionalNumber(ref.width) &&
    isOptionalNumber(ref.height) &&
    isOptionalNumber(ref.durationMs) &&
    (ref.thumbhash === undefined || isString(ref.thumbhash, 100))
  );
}

export function isLinkPreview(value: unknown): value is LinkPreview {
  if (!value || typeof value !== 'object') return false;
  const preview = value as Record<string, unknown>;
  return (
    isString(preview.url, 2048) &&
    /^https?:\/\//i.test(preview.url as string) &&
    isOptionalString(preview.title, 300) &&
    isOptionalString(preview.description, 600) &&
    isOptionalString(preview.siteName, 100) &&
    (preview.thumb === undefined ||
      (isString(preview.thumb, MAX_THUMB_CHARS) &&
        /^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/]+=*$/.test(preview.thumb as string)))
  );
}

export function isLocation(value: unknown): value is Location {
  if (!value || typeof value !== 'object') return false;
  const location = value as Record<string, unknown>;
  return (
    isCoordinates(location) &&
    isOptionalString(location.label, 200) &&
    isOptionalNumber(location.until)
  );
}

export function isRefTarget(value: unknown): value is RefTarget {
  if (!value || typeof value !== 'object') return false;
  const { type, id } = value as Record<string, unknown>;
  return (type === 'todo' || type === 'expense') && typeof id === 'string' && UUID.test(id);
}

export const isStatusEvent = (value: unknown) =>
  typeof value === 'string' && /^[a-z][a-z-]{0,39}$/.test(value);

/** Up to eight short named strings; an empty string stands for "none" (a theme turned off). */
export function isStatusParams(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const entries = Object.entries(value);
  return (
    entries.length <= 8 &&
    entries.every(
      ([key, item]) =>
        /^[a-zA-Z]{1,20}$/.test(key) && typeof item === 'string' && item.length <= 200,
    )
  );
}

export function isSenderDevice(value: unknown): value is SenderDevice {
  if (!value || typeof value !== 'object') return false;
  const device = value as Record<string, unknown>;
  return (device.type === 'phone' || device.type === 'web') && isString(device.name, 80);
}

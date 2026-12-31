import type { DirectorySnapshot } from './directory.type';

/** Realtime topics and payloads (SUPABASE.md 3.2). The message `type` is the event name. */

/**
 * Documents the device message shape below (SUPABASE.md 8.10). Sent as `X-Famic-Protocol`, not
 * negotiated: every field added in 2 is optional and the app decides by whether it is there.
 */
export const REALTIME_PROTOCOL = 2;

export const deviceTopic = (deviceId: string) => `d:${deviceId}`;
export const userTopic = (userId: string) => `u:${userId}`;
export const familyTopic = (familyId: string) => `f:${familyId}`;

export type Topic = { kind: 'device' | 'user' | 'family'; id: string };

/** Inverse of the topic builders; null for anything else. */
export function parseTopic(topic: string): Topic | null {
  const kinds = { d: 'device', u: 'user', f: 'family' } as const;
  const key = topic.slice(0, 2);
  const id = topic.slice(2);
  if (!id || !(key[0] in kinds) || key[1] !== ':') return null;
  return { kind: kinds[key[0] as keyof typeof kinds], id };
}

/** The same row `GET /envelopes` returns. */
export type LiveEnvelope = {
  id: string;
  senderUserId: string;
  senderDeviceId: string;
  ciphertext: string;
  createdAt: string;
};

/**
 * Center to one device, on `d:<deviceId>`. `seq` is a per-device counter for gap detection; the
 * data fields are absent in the nudge form (older center, or a message over the size limit).
 */
export type DeviceMessage =
  | { type: 'envelopes'; seq?: number; envelope?: LiveEnvelope }
  | {
      type: 'family-changed';
      scope: string;
      seq?: number;
      familyId?: string;
      directory?: DirectorySnapshot;
    }
  | { type: 'signed-out'; reason?: 'removed' | 'left' | 'family_deleted'; seq?: number }
  /** The device's one-time prekeys are running low: it uploads more (an older app ignores this). */
  | { type: 'prekeys-low'; seq?: number };

/** Client to client, on `u:<userId>`. */
export type UserMessage =
  | { type: 'typing'; userId: string; conversationId: string }
  | { type: 'viewing'; userId: string; conversationId: string; on: boolean };

/** Presence state on `f:<familyId>`, one per socket. */
export type PresenceState = { userId: string; state: 'active' };

export type RealtimeMessage = DeviceMessage | UserMessage;

/** `POST /v1/realtime/token`: 15 minutes, claims `{sub, did, role, aud, exp}`. */
export type RealtimeTokenResponse = { token: string; expiresAt: number };

/** `POST /v1/presence` */
export type PresenceRequest = { state: 'away' | 'hidden' };

/** `GET /v1/last-seen?userIds=a,b`: epoch ms, null when unknown or not shared. */
export type LastSeenResponse = Record<string, number | null>;

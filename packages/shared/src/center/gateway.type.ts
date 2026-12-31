/** The push gateway in famic-api (PLAN 6). A center never holds a device's FCM token, only a handle. */
import { canonicalJson } from './descriptor.type';

export const PUSH_HEADERS = {
  center: 'x-famic-center',
  signature: 'x-famic-signature',
  timestamp: 'x-famic-timestamp',
} as const;

/** Never carries text from a center. `wake` is always silent. */
export type PushKind = 'message' | 'wake' | 'family';

/** `POST /control/v1/push/handles` */
export type PushHandleRequest = {
  fcmToken: string;
  platform: 'android' | 'ios' | 'web';
  centerId: string;
};
export type PushHandleResponse = { handle: string };

/** `POST /control/v1/push`, signed by the center's Ed25519 key. */
export type PushRequest = { handles: string[]; kind: PushKind };
/** `gone` lists handles whose token is dead (FCM 410); the center drops them. */
export type PushResponse = { sent: number; gone: string[] };

/** What the device receives: the kind and the center to catch up. */
export type PushPayload = { kind: PushKind; c: string };

/** The bytes the center signs: the timestamp (ms) and the exact request body. */
export const pushSigningInput = (timestamp: number | string, body: string) =>
  `${timestamp}.${body}`;

/** Convenience for callers that hold the object rather than the serialized body. */
export const pushBody = (request: PushRequest) => canonicalJson(request);

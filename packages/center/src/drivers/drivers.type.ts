import type { JsonWebKey } from 'node:crypto';

import type { PushBatch, PushNotice } from '../services/push/push-message.util';

/** Encrypted blobs: attachments at the top level, avatars under `avatars/`. */
export type FilesDriver = {
  put(path: string, bytes: Uint8Array): Promise<void>;
  get(path: string): Promise<Uint8Array | null>;
  delete(path: string): Promise<void>;
  /** Top-level names whose file is older than `before` (epoch ms). */
  olderThan(before: number): Promise<string[]>;
  /**
   * Writes an upload straight from its body, so it never sits in memory whole. Resolves with the
   * size written, or null (and keeps no file) once the body passes `max`.
   */
  putStream?(path: string, body: ReadableStream<Uint8Array>, max: number): Promise<number | null>;
  /** The file as a lazy Blob, so a download streams from disk instead of loading it whole. */
  open?(path: string): Promise<Blob | null>;
  /** A short-lived download link, for stores that serve files themselves; null to stream instead. */
  signedUrl?(path: string, seconds: number): Promise<string | null>;
  /** For health: whether the store answers, or null when it has nowhere to put files (no bucket). */
  ready?(): Promise<boolean | null>;
};

/**
 * Center to device nudges. `topic` comes from `deviceTopic` in `@famic/shared`. A driver that sends
 * over the network returns the send, so an Edge Function can keep the isolate alive until it lands.
 */
export type PublishDriver = {
  publish(topic: string, message: object): unknown;
  /** Several messages at once, where the driver can send them in one go (one SQL statement). */
  publishMany?(items: { topic: string; message: object }[]): unknown;
};

/** Wakes devices that have no open connection. Never throws: a failed push must not fail a send. */
export type PushDriver = {
  /** A family event: wakes every device of these users that hasn't turned pushes off. */
  notice(userIds: string[], notice: PushNotice): Promise<void>;
  /** An envelope batch: wakes the devices whose push mode wants it. */
  notify(deviceIds: string[], batch: PushBatch): Promise<void>;
};

/** One counter in a batch: `by` 1 spends from it, 0 only reads it. */
export type KvHit = { key: string; windowMs: number; by: 0 | 1 };

/**
 * Fixed-window counters shared by every worker of the center. One call counts a whole batch (each
 * key once) and answers in the same order.
 */
export type KvDriver = {
  hit(hits: KvHit[], now: number): Promise<{ count: number; resetAt: number }[]>;
};

/** Turns an uploaded profile photo into what is stored and served. Throws when it can't read it. */
export type ImageDriver = { reencodeAvatar(bytes: Uint8Array): Promise<Uint8Array> };

/** The center's Ed25519 identity. */
export type CenterKey = {
  centerId: string;
  /** Raw public key, base64url. */
  publicKey: string;
  /** Ed25519 signature, base64url. */
  sign(data: string): string;
};

export type KeysDriver = {
  center(): CenterKey | null;
  /** The ES256 private JWK that signs realtime tokens, when the center has a realtime service. */
  realtime(): JsonWebKey | null;
};

export type Drivers = {
  files: FilesDriver;
  publish: PublishDriver;
  push: PushDriver;
  kv: KvDriver;
  image: ImageDriver;
  keys: KeysDriver;
};

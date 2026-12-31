import {
  bigint,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

import { PUSH_MODES } from '@famic/crypto';

import { users } from './user.schema';

/**
 * One row per installed app. Messages are encrypted per device, so a device is the unit the server
 * routes to, and its public keys are what other devices start a session from.
 */
export const devices = pgTable(
  'devices',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    /** Null for devices registered before the column existed. */
    platform: text({ enum: ['android', 'web'] }),
    /** What the app reports about itself for the linked devices list; null until it has. */
    model: text(),
    os: text(),
    browser: text(),
    appVersion: text('app_version'),
    /** Ed25519, base64. Signs the signed prekey and is what a safety number is built from. */
    signingKey: text('signing_key').notNull(),
    /** X25519, base64. The long-term half of the X3DH agreement. */
    identityKey: text('identity_key').notNull(),
    /** The identity key signed by the signing key. Checked on upload and again by every client. */
    identityKeySignature: text('identity_key_signature').notNull(),
    signedPrekeyId: integer('signed_prekey_id').notNull(),
    signedPrekey: text('signed_prekey').notNull(),
    signedPrekeySignature: text('signed_prekey_signature').notNull(),
    /**
     * Where wakes go, `<gateway>#<handle>` (`push-target.util.ts`); null before permission and when
     * turned off. Rows from before the gateway may still hold a raw FCM token, which nothing sends to.
     */
    pushToken: text('push_token'),
    /** What a push to this device may say: nothing, a content-free notice, or a data-only nudge. */
    pushMode: text('push_mode', { enum: PUSH_MODES }).notNull().default('show'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    /** Counter on this device's realtime messages, so the app can tell it missed one. */
    liveSeq: bigint('live_seq', { mode: 'number' }).notNull().default(0),
  },
  (table) => [index('devices_user_idx').on(table.userId)],
);

/** Handed out once each. A key served twice weakens every session started from it. */
export const oneTimePrekeys = pgTable(
  'one_time_prekeys',
  {
    id: uuid().primaryKey().defaultRandom(),
    deviceId: uuid('device_id')
      .notNull()
      .references(() => devices.id, { onDelete: 'cascade' }),
    keyId: integer('key_id').notNull(),
    publicKey: text('public_key').notNull(),
  },
  (table) => [unique().on(table.deviceId, table.keyId)],
);

/** The bearer token is never stored, only its SHA-256, so a database leak signs nobody in. */
export const sessions = pgTable(
  'sessions',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    deviceId: uuid('device_id').references(() => devices.id, { onDelete: 'cascade' }),
    /**
     * The phone that linked this session by QR. A web session lives only while that phone does:
     * removing the phone sets this to null, and the auth middleware then refuses the browser.
     */
    parentDeviceId: uuid('parent_device_id').references(() => devices.id, { onDelete: 'set null' }),
    tokenHash: text('token_hash').notNull().unique(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('sessions_user_idx').on(table.userId),
    index('sessions_device_idx').on(table.deviceId),
    index('sessions_parent_device_idx').on(table.parentDeviceId),
  ],
);

export type Device = typeof devices.$inferSelect;

import { PUSH_MODES } from '@famic/crypto';

import { nullable, t } from '../utils/schema.util';

const base64Key = t.String({ minLength: 40, maxLength: 64 });
const signature = t.String({ minLength: 80, maxLength: 100 });
const keyId = t.Integer({ minimum: 0, maximum: 2147483647 });
const pushMode = t.Union(PUSH_MODES.map((mode) => t.Literal(mode)));

/** What the app says about itself for the linked devices list, sent at registration and on launch. */
const deviceDetails = {
  model: t.Optional(t.String({ maxLength: 80 })),
  os: t.Optional(t.String({ maxLength: 80 })),
  browser: t.Optional(t.String({ maxLength: 80 })),
  appVersion: t.Optional(t.String({ maxLength: 40 })),
};

export const registerDeviceBody = t.Object({
  name: t.String({ minLength: 1, maxLength: 80 }),
  platform: t.Optional(t.Union([t.Literal('android'), t.Literal('web')])),
  ...deviceDetails,
  identityKey: base64Key,
  identityKeySignature: signature,
  signingKey: base64Key,
  signedPrekeyId: keyId,
  signedPrekey: base64Key,
  signedPrekeySignature: signature,
});

export const deviceDetailsBody = t.Object(deviceDetails);

export const deviceNameBody = t.Object({ name: t.String({ minLength: 1, maxLength: 80 }) });

export const prekeysBody = t.Object({
  prekeys: t.Array(t.Object({ keyId, publicKey: base64Key }), { maxItems: 200 }),
});

export const pushTokenBody = t.Object({
  /** Where this device's wakes go: its push gateway and the handle the gateway sealed. */
  push: t.Optional(
    nullable(
      t.Object({
        gateway: t.String({ maxLength: 512 }),
        handle: t.String({ minLength: 1, maxLength: 2048, pattern: '^[A-Za-z0-9_-]+$' }),
      }),
    ),
  ),
  /** What older apps send, a raw FCM token: accepted and not stored. */
  pushToken: t.Optional(nullable(t.String({ maxLength: 4096 }))),
  /** Sent with the token so a device signed in again keeps the choice it had. */
  pushMode: t.Optional(pushMode),
});

export const pushModeBody = t.Object({ pushMode });

export const signedPrekeyBody = t.Object({
  signedPrekeyId: keyId,
  signedPrekey: base64Key,
  signedPrekeySignature: signature,
});

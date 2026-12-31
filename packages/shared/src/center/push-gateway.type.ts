/**
 * famic's push gateway: a stateless Worker that holds the FCM key, so a family center never does. A
 * device seals its FCM token there into an opaque handle and gives its center only the gateway's
 * URL and the handle. The center asks the gateway to wake the device; a wake carries no content.
 */

/** `POST <gateway>/seal` */
export type SealRequest = { token: string };
export type SealResponse = { handle: string };

/**
 * `POST <gateway>/wake`, answered with no body: 202 sent, 400 a bad handle, 410 the token is dead
 * (drop the registration), 429 too many wakes.
 */
export type WakeRequest = { handle: string };

/** The FCM data a woken device gets, and nothing else. */
export type WakeData = { t: 'wake' };

/** Where a device's wakes go. */
export type PushRegistration = { gateway: string; handle: string };

/**
 * `PUT /devices/:id/push-token`. `pushToken` is what older apps send (a raw FCM token): a center
 * accepts it and stores nothing, so such a device gets no push while closed.
 */
export type PushTokenRequest = {
  push?: PushRegistration | null;
  pushToken?: string | null;
  pushMode?: 'off' | 'hide' | 'show';
};

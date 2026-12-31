import { eq, inArray } from 'drizzle-orm';

import { db } from '../../db/client';
import { devices } from '../../db/schema';
import {
  DEFAULT_TOKEN_URI,
  EARLY_MS,
  signJwt,
  type ServiceAccount,
} from './service-account.service';
import {
  knownHint,
  pushMessage,
  senderName,
  type FcmMessage,
  type Fetch,
  type PushBatch,
} from './push-message.util';
import {
  chatPath,
  noticeMessage,
  pushKind,
  webPushMessage,
  type PushNotice,
} from './web-push.util';

const GONE = 'token wiped';

/** FCM HTTP v1 sender. With no account every call is a no-op, so callers never check. */
export function createPush(account: ServiceAccount | null, fetchFn: Fetch = fetch, now = Date.now) {
  let cached: { token: string; expiresAt: number } | null = null;
  let pending: Promise<string> | null = null;

  async function mint() {
    const acct = account as ServiceAccount;
    const response = await fetchFn(acct.token_uri ?? DEFAULT_TOKEN_URI, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: await signJwt(acct, now()),
      }),
    });
    if (!response.ok) throw new Error(`Google OAuth answered ${response.status}`);
    const { access_token, expires_in } = (await response.json()) as {
      access_token: string;
      expires_in: number;
    };
    cached = { token: access_token, expiresAt: now() + expires_in * 1000 - EARLY_MS };
    return access_token;
  }

  function accessToken() {
    if (cached && cached.expiresAt > now()) return Promise.resolve(cached.token);
    // One mint at a time, so a burst of messages shares a single token request.
    pending ??= mint().finally(() => (pending = null));
    return pending;
  }

  /** What happened to one push, for the per-push log line. */
  async function sendOne(message: FcmMessage, retry = true): Promise<string> {
    const acct = account as ServiceAccount;
    const response = await fetchFn(
      `https://fcm.googleapis.com/v1/projects/${acct.project_id}/messages:send`,
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${await accessToken()}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ message }),
      },
    );
    if (response.ok) return 'sent';

    if (response.status === 401 && retry) {
      cached = null;
      return sendOne(message, false);
    }
    if (response.status === 404 || (await response.clone().text()).includes('UNREGISTERED')) {
      await db.update(devices).set({ pushToken: null }).where(eq(devices.pushToken, message.token));
      return `FCM ${response.status}, ${GONE}`;
    }
    return `FCM ${response.status}`;
  }

  /**
   * One log line per push: a short device id, the kind and the outcome. Never the content or the
   * token, so a missing delivery can be traced without logging anything private.
   */
  async function sendAll(messages: { message: FcmMessage; deviceId: string; kind: string }[]) {
    await Promise.all(
      messages.map(async ({ message, deviceId, kind }) => {
        const outcome = await sendOne(message).catch(
          (error: unknown) => `failed (${error instanceof Error ? error.message : 'error'})`,
        );
        console.info(`Push: ${deviceId.slice(0, 8)} ${pushKind(message, kind)} ${outcome}`);
      }),
    );
  }

  return {
    enabled: account !== null,
    /**
     * One raw FCM message, for callers that hold the token themselves (famic-api's push gateway).
     * `gone` means FCM no longer knows the token.
     */
    async send(message: FcmMessage): Promise<'sent' | 'gone' | 'failed'> {
      if (!account) return 'failed';
      const outcome = await sendOne(message).catch(() => 'failed');
      return outcome === 'sent' ? 'sent' : outcome.endsWith(GONE) ? 'gone' : 'failed';
    },
    /** A notice to every device of these users, as each device's push mode allows. Never throws. */
    async notice(userIds: string[], notice: PushNotice) {
      if (!account || !userIds.length) return;
      try {
        const rows = await db
          .select({
            id: devices.id,
            token: devices.pushToken,
            mode: devices.pushMode,
            platform: devices.platform,
          })
          .from(devices)
          .where(inArray(devices.userId, userIds));
        await sendAll(
          rows.flatMap((row) => {
            let message = row.token ? noticeMessage(row.token, row.mode, notice) : null;
            if (row.platform === 'web') message = webPushMessage(message, '/family');
            return message ? [{ message, deviceId: row.id, kind: 'notice' }] : [];
          }),
        );
      } catch (error) {
        console.warn('Push failed', error instanceof Error ? error.message : '');
      }
    },
    /**
     * Pushes to each device that has a token, as its push mode allows. Never throws: a failed push
     * must not fail a send.
     */
    async notify(deviceIds: string[], batch: PushBatch) {
      if (!account || !deviceIds.length) return;
      // Receipts and other quiet batches skip the lookup: no mode would push them.
      if (!pushMessage('', 'hide', batch, '') && !pushMessage('', 'show', batch, '')) return;
      try {
        const rows = await db
          .select({
            id: devices.id,
            token: devices.pushToken,
            mode: devices.pushMode,
            userId: devices.userId,
            platform: devices.platform,
          })
          .from(devices)
          .where(inArray(devices.id, deviceIds));
        const sender = rows.some((row) => row.token && row.mode === 'hide')
          ? await senderName(batch.senderUserId)
          : '';
        const messages = rows.flatMap((row) => {
          // The sender's own other devices get the data push to sync, never "you sent a message".
          const mode = row.userId === batch.senderUserId && row.mode === 'hide' ? 'show' : row.mode;
          let message = row.token ? pushMessage(row.token, mode, batch, sender) : null;
          // A browser has no background sync to wake, so the sender's own browser gets nothing.
          if (row.platform === 'web')
            message =
              row.userId === batch.senderUserId
                ? null
                : webPushMessage(message, chatPath(mode, batch, row.userId));
          return message
            ? [
                {
                  message,
                  deviceId: row.id,
                  kind: batch.wake ? 'wake' : (knownHint(batch.hint) ?? 'message'),
                },
              ]
            : [];
        });
        await sendAll(messages);
      } catch (error) {
        console.warn('Push failed', error instanceof Error ? error.message : '');
      }
    },
  };
}

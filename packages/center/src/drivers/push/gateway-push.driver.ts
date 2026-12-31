import {
  PUSH_HEADERS,
  pushBody,
  pushSigningInput,
  type PushKind,
  type PushResponse,
} from '@famic/shared';
import { inArray } from 'drizzle-orm';

import { env } from '../../config/env.service';
import { db } from '../../db/client';
import { devices } from '../../db/schema';
import { pushMessage } from '../../services/push/push-message.util';
import type { KeysDriver, PushDriver } from '../drivers.type';

/** The push tokens (gateway handles) of these devices or users, with each device's mode. */
const handlesOf = async (column: typeof devices.id | typeof devices.userId, ids: string[]) =>
  (
    await db
      .select({ token: devices.pushToken, mode: devices.pushMode })
      .from(devices)
      .where(inArray(column, ids))
  ).filter((row): row is { token: string; mode: typeof row.mode } => !!row.token);

/**
 * Pushes through famic's gateway (PLAN 6): a device's push token here is a gateway handle, never an
 * FCM token, and a push carries only its kind. Signed with the center key; handles the gateway
 * reports dead are wiped.
 */
export function gatewayPush(keys: KeysDriver, fetchFn: typeof fetch = fetch): PushDriver {
  async function send(handles: string[], kind: PushKind) {
    const key = keys.center();
    if (!key || !handles.length) return;
    const body = pushBody({ handles, kind });
    const timestamp = Date.now();
    try {
      const response = await fetchFn(`${env.gatewayUrl}/control/v1/push`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          [PUSH_HEADERS.center]: key.centerId,
          [PUSH_HEADERS.timestamp]: String(timestamp),
          [PUSH_HEADERS.signature]: key.sign(pushSigningInput(timestamp, body)),
        },
        body,
      });
      if (!response.ok) throw new Error(`gateway answered ${response.status}`);
      const { gone } = (await response.json()) as PushResponse;
      if (gone.length)
        await db.update(devices).set({ pushToken: null }).where(inArray(devices.pushToken, gone));
    } catch (error) {
      console.warn('Push failed', error instanceof Error ? error.message : '');
    }
  }

  return {
    // A center never holds FCM tokens, so it never sends a raw message.
    send: async () => 'failed' as const,
    get enabled() {
      return keys.center() !== null;
    },
    async notice(userIds) {
      if (!userIds.length) return;
      const rows = await handlesOf(devices.userId, userIds).catch(() => []);
      await send(
        rows.filter((row) => row.mode !== 'off').map((row) => row.token),
        'family',
      );
    },
    async notify(deviceIds, batch) {
      if (!deviceIds.length) return;
      const rows = await handlesOf(devices.id, deviceIds).catch(() => []);
      // The same per-mode rule as direct FCM decides who gets one; the gateway only says the kind.
      const handles = rows
        .filter((row) => pushMessage(row.token, row.mode, batch, ''))
        .map((row) => row.token);
      await send(handles, batch.wake ? 'wake' : 'message');
    },
  };
}

import type { WakeRequest } from '@famic/shared';
import { eq, inArray } from 'drizzle-orm';

import { db } from '../../db/client';
import { devices } from '../../db/schema';
import { wakes } from '../../services/push/push-message.util';
import { pushTargetOf } from '../../services/push/push-target.util';
import type { PushDriver } from '../drivers.type';

const RETRY_MS = 1000;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type Row = {
  id: string;
  token: string | null;
  mode: 'off' | 'hide' | 'show';
  userId: string;
  platform: string | null;
};

const rows = (column: typeof devices.id | typeof devices.userId, ids: string[]): Promise<Row[]> =>
  db
    .select({
      id: devices.id,
      token: devices.pushToken,
      mode: devices.pushMode,
      userId: devices.userId,
      platform: devices.platform,
    })
    .from(devices)
    .where(inArray(column, ids));

/**
 * Wakes devices through the push gateway each one registered (famic's, by default). The center
 * holds no push key and sends no content: only the device's sealed handle goes to the gateway.
 */
export function wakePush(fetchFn: typeof fetch = fetch, wait = sleep): PushDriver {
  /** What happened, for the log line: an HTTP status or `failed`. */
  async function post(url: string, body: string) {
    const response = await fetchFn(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
    }).catch(() => null);
    return response?.status ?? 0;
  }

  async function wakeOne(row: Row) {
    const target = pushTargetOf(row.token);
    if (!target) return;
    const url = `${target.gateway}/wake`;
    const body = JSON.stringify({ handle: target.handle } satisfies WakeRequest);
    let status = await post(url, body);
    // One retry for a network error or a gateway fault; 4xx answers are final, and a 429 means a
    // wake went out moments ago, which already syncs everything.
    if (status === 0 || status >= 500) {
      await wait(RETRY_MS);
      status = await post(url, body);
    }
    if (status === 410)
      await db.update(devices).set({ pushToken: null }).where(eq(devices.pushToken, row.token!));
    // A short device id and the outcome, never the handle.
    console.info(`Push: ${row.id.slice(0, 8)} wake ${status || 'failed'}`);
  }

  const wakeAll = (list: Row[]) => Promise.all(list.map((row) => wakeOne(row).catch(() => {})));

  return {
    async notice(userIds) {
      if (!userIds.length) return;
      try {
        await wakeAll((await rows(devices.userId, userIds)).filter((row) => row.mode !== 'off'));
      } catch (error) {
        console.warn('Push failed', error instanceof Error ? error.message : '');
      }
    },
    async notify(deviceIds, batch) {
      if (!deviceIds.length || (!wakes('show', batch) && !wakes('hide', batch))) return;
      try {
        const list = (await rows(devices.id, deviceIds)).filter((row) => {
          const own = row.userId === batch.senderUserId;
          // A browser has no background work to wake, and doesn't need its own sends.
          if (row.platform === 'web') return !own && !batch.wake && wakes(row.mode, batch);
          // The sender's other phones sync their own sends, as show mode would.
          return wakes(own && row.mode === 'hide' ? 'show' : row.mode, batch);
        });
        await wakeAll(list);
      } catch (error) {
        console.warn('Push failed', error instanceof Error ? error.message : '');
      }
    },
  };
}

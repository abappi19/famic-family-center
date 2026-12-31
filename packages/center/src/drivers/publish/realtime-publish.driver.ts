import { sql } from 'drizzle-orm';

import { db } from '../../db/client';
import type { PublishDriver } from '../drivers.type';

/**
 * Supabase Realtime broadcast through `realtime.send` on the center's own database connection, to
 * private topics that only the right device or user may join (the center's RLS policies). The
 * message's `type` is the event name.
 */
export const realtimePublish: PublishDriver = {
  publish(topic, message) {
    return realtimePublish.publishMany!([{ topic, message }]);
  },
  /** One statement for every message, however many devices it goes to. */
  publishMany(items) {
    const rows = items.map(({ topic, message }) => ({
      topic,
      event: (message as { type?: string }).type ?? 'message',
      payload: message,
    }));
    return db
      .execute(
        sql`select realtime.send(m.payload, m.event, m.topic, true) from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as m(payload jsonb, event text, topic text)`,
      )
      .catch((error: { code?: string }) => console.warn('Realtime send failed', error.code ?? ''));
  },
};

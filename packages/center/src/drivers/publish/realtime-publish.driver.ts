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
    const event = (message as { type?: string }).type ?? 'message';
    return db
      .execute(
        sql`select realtime.send(${JSON.stringify(message)}::jsonb, ${event}, ${topic}, true)`,
      )
      .catch((error: { code?: string }) => console.warn('Realtime send failed', error.code ?? ''));
  },
};

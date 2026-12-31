import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { db } from '../db/client';
import { setDrivers } from '../drivers';
import { noPublish } from '../drivers/publish/none-publish.driver';
import { realtimePublish } from '../drivers/publish/realtime-publish.driver';
import { publishTo } from '../services/delivery.service';
import { registerDevice, signUp } from './api.fixture';

// Supabase's `realtime.send`, stood in for by a table, so the driver's SQL really runs.
await db.execute(sql`create schema if not exists realtime`);
await db.execute(sql`create table realtime.sent (payload jsonb, event text, topic text)`);
await db.execute(sql`create function realtime.send(payload jsonb, event text, topic text, private boolean)
  returns void language sql as $$ insert into realtime.sent values (payload, event, topic) $$`);

const count = () => (globalThis as { __queryCount?: { value: number } }).__queryCount!.value;

describe('realtime publish driver', () => {
  it('sends a delivery to every device in one statement after the seq bump', async () => {
    const ana = await signUp('ana');
    const devices = await Promise.all([1, 2, 3].map(() => registerDevice(ana.token)));
    setDrivers({ publish: realtimePublish });
    const before = count();
    let work: Promise<unknown> = Promise.resolve();
    await publishTo(
      devices.map((d) => d.id),
      (id) => ({ type: 'envelopes', to: id }),
      (w) => (work = w),
    );
    await work;
    setDrivers({ publish: noPublish });

    // The seq bump, then one `realtime.send` statement for all three.
    expect(count() - before).toBe(2);
    const rows = (await db.execute(sql`select * from realtime.sent order by topic`)) as unknown as {
      rows: { payload: { to: string; seq: number }; event: string; topic: string }[];
    };
    expect(rows.rows).toHaveLength(3);
    for (const row of rows.rows) {
      expect(row.event).toBe('envelopes');
      expect(row.topic).toBe(`d:${row.payload.to}`);
      expect(row.payload.seq).toBe(1);
    }
  });
});

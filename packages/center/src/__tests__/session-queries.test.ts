import { eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';

import { db } from '../db/client';
import { devices } from '../db/schema';
import { SESSION_CACHE_MS } from '../services/session.service';
import { call, registerDevice, signUp } from './api.fixture';
import { app } from './app.fixture';

const counter = (globalThis as unknown as { __queryCount: { value: number } }).__queryCount;

const providers = (token: string) =>
  app.handle(
    new Request('http://famic.test/gifs/providers', {
      headers: { authorization: `Bearer ${token}`, 'cf-connecting-ip': '10.6.0.1' },
    }),
  );

/** The update is fire-and-forget; give it a tick to reach the database. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

describe('queries per authenticated request', () => {
  it('is one, the session lookup, while the device was seen a minute ago; none for a repeat read', async () => {
    const { token } = await signUp('queries');
    const device = await registerDevice(token);
    await db.update(devices).set({ lastSeenAt: new Date() }).where(eq(devices.id, device.id));
    await providers(token); // loads the cached settings

    counter.value = 0;
    expect((await providers(token)).status).toBe(200);
    await settle();
    // Read within SESSION_CACHE_MS of the last: the session is reused.
    expect(counter.value).toBe(0);

    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + SESSION_CACHE_MS);
    counter.value = 0;
    expect((await providers(token)).status).toBe(200);
    await settle();
    clock.mockRestore();
    // The session lookup, and the settings, which are cached for 30 s as well.
    expect(counter.value).toBe(2);
  });

  it('adds the last-seen write only once the device has been quiet for five minutes', async () => {
    const { token } = await signUp('queries');
    const device = await registerDevice(token);
    const quiet = new Date(Date.now() - 6 * 60_000);
    await db.update(devices).set({ lastSeenAt: quiet }).where(eq(devices.id, device.id));
    await providers(token);
    await settle();

    const [row] = await db.select().from(devices).where(eq(devices.id, device.id));
    expect(row!.lastSeenAt.getTime()).toBeGreaterThan(quiet.getTime());
    counter.value = 0;
    await providers(token);
    await settle();
    expect(counter.value).toBe(0);
  });

  it('drops the reused session once the person signs out', async () => {
    const { token } = await signUp('queries');
    await registerDevice(token);
    expect((await providers(token)).status).toBe(200);
    expect((await call('POST', '/auth/logout', { token })).status).toBe(200);
    expect((await providers(token)).status).toBe(401);
  });
});

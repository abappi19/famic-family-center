import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { db } from '../db/client';
import { sessions } from '../db/schema';
import { RECOVERY_AGE_MS } from '../services/password-change.service';
import { call, deviceKeys, registerDevice, signUp } from './api.fixture';

const login = (username: string, password: string) =>
  call('POST', '/auth/login', { body: { username, password } });

describe('password change', () => {
  it('needs the current password, then signs out the other devices if asked', async () => {
    const me = await signUp('pw');
    await registerDevice(me.token);
    const other = await login(me.username, 'correct horse');
    await registerDevice(other.body.token);

    const wrong = await call('PUT', '/me/password', {
      token: me.token,
      body: { current: 'nope', next: 'battery staple', signOutOthers: true },
    });
    expect(wrong.status).toBe(403);

    const changed = await call('PUT', '/me/password', {
      token: me.token,
      body: { current: 'correct horse', next: 'battery staple', signOutOthers: true },
    });
    expect(changed.status).toBe(200);
    expect((await login(me.username, 'correct horse')).status).toBe(401);
    expect((await login(me.username, 'battery staple')).status).toBe(200);
    expect((await call('GET', '/me', { token: other.body.token })).status).toBe(401);
    expect((await call('GET', '/me', { token: me.token })).status).toBe(200);
  });

  it('lets a device signed in for a day set a new one without the old', async () => {
    const me = await signUp('pw');
    await registerDevice(me.token);
    const body = { next: 'battery staple', signOutOthers: false };

    expect((await call('PUT', '/me/password', { token: me.token, body })).status).toBe(403);

    await db
      .update(sessions)
      .set({ createdAt: new Date(Date.now() - RECOVERY_AGE_MS - 1000) })
      .where(eq(sessions.userId, me.user.id));
    expect((await call('PUT', '/me/password', { token: me.token, body })).status).toBe(200);
    expect((await login(me.username, 'battery staple')).status).toBe(200);
  });

  it('never lets a web companion set a new one without the old', async () => {
    const me = await signUp('pw');
    const phone = await registerDevice(me.token);
    const web = await login(me.username, 'correct horse');
    const { body: linked } = await call('POST', '/devices', {
      token: web.body.token,
      body: { ...deviceKeys().body, name: 'Browser', platform: 'web' },
    });
    // Linked by the phone, as a scanned QR code does, and both signed in for over a day.
    await db
      .update(sessions)
      .set({ parentDeviceId: phone.id })
      .where(eq(sessions.deviceId, linked.device.id));
    await db
      .update(sessions)
      .set({ createdAt: new Date(Date.now() - RECOVERY_AGE_MS - 1000) })
      .where(eq(sessions.userId, me.user.id));

    const body = { next: 'battery staple', signOutOthers: true };
    expect((await call('PUT', '/me/password', { token: web.body.token, body })).status).toBe(403);
    expect((await login(me.username, 'correct horse')).status).toBe(200);
    expect((await call('PUT', '/me/password', { token: me.token, body })).status).toBe(200);
  });
});

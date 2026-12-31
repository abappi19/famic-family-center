import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { db } from '../db/client';
import { backupKeys } from '../db/schema';
import { call, fakeKey, registerDevice, signUp } from './api.fixture';

async function phone(name = 'bk') {
  const me = await signUp(name);
  await registerDevice(me.token);
  return me;
}

describe('backup key', () => {
  it('needs a signed-in, registered device', async () => {
    expect((await call('GET', '/me/backup-key')).status).toBe(401);
    const linking = await signUp('bk');
    expect((await call('GET', '/me/backup-key', { token: linking.token })).status).toBe(409);
  });

  it('keeps the first key stored and returns it to every device of the account', async () => {
    const me = await phone();
    expect((await call('GET', '/me/backup-key', { token: me.token })).body).toEqual({ key: null });

    const first = fakeKey();
    const put = await call('PUT', '/me/backup-key', { token: me.token, body: { key: first } });
    expect(put.body).toEqual({ key: first });
    // A second phone racing the first keeps the first key, so both seal with the same one.
    const again = await call('PUT', '/me/backup-key', {
      token: me.token,
      body: { key: fakeKey() },
    });
    expect(again.body).toEqual({ key: first });
    expect((await call('GET', '/me/backup-key', { token: me.token })).body).toEqual({ key: first });

    const other = await phone();
    expect((await call('GET', '/me/backup-key', { token: other.token })).body).toEqual({
      key: null,
    });
  });

  it('refuses anything but 32 bytes of base64', async () => {
    const me = await phone();
    const bad = await call('PUT', '/me/backup-key', { token: me.token, body: { key: 'short' } });
    expect(bad.status).toBe(400);
  });

  it('limits how often the key is read', async () => {
    const me = await phone();
    const statuses = [];
    for (let i = 0; i < 11; i++)
      statuses.push((await call('GET', '/me/backup-key', { token: me.token })).status);
    expect(statuses.at(-2)).toBe(200);
    expect(statuses.at(-1)).toBe(429);
  });

  it('is deleted with the account', async () => {
    const me = await phone();
    await call('PUT', '/me/backup-key', { token: me.token, body: { key: fakeKey() } });
    const deleted = await call('DELETE', '/me', {
      token: me.token,
      body: { password: 'correct horse' },
    });
    expect(deleted.status).toBe(200);
    expect(await db.select().from(backupKeys).where(eq(backupKeys.userId, me.user.id))).toEqual([]);
  });
});

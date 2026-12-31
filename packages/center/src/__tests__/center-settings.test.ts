import { sql } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';

import { db } from '../db/client';

import { app } from './app.fixture';
import { capabilitiesOf } from '../services/center-capabilities.service';
import {
  DEFAULT_SETTINGS,
  loadSettings,
  updateSettings,
} from '../services/center-settings.service';
import { call, registerDevice, signUp } from './api.fixture';

afterEach(async () => {
  await updateSettings({ attachments: true, allowedOrigins: DEFAULT_SETTINGS.allowedOrigins });
});

const corsFor = async (origin: string) =>
  (await app.handle(new Request('http://famic.test/health', { headers: { origin } }))).headers.get(
    'access-control-allow-origin',
  );

describe('center settings', () => {
  it('serves the defaults on a database without the settings table', async () => {
    await db.execute(sql`alter table center_settings rename to center_settings_away`);
    try {
      expect(await loadSettings(Date.now() + 60_000)).toEqual(DEFAULT_SETTINGS);
      expect((await call('GET', '/health')).status).toBe(200);
    } finally {
      await db.execute(sql`alter table center_settings_away rename to center_settings`);
    }
  });

  it('uses the defaults until the owner changes one, then the change wins', async () => {
    expect(await loadSettings()).toEqual(DEFAULT_SETTINGS);
    const changed = await updateSettings({ name: 'Rahman family' });
    expect(changed).toEqual({ ...DEFAULT_SETTINGS, name: 'Rahman family' });
    expect((await updateSettings({ accent: '#000000' })).name).toBe('Rahman family');
    await updateSettings({ name: DEFAULT_SETTINGS.name, accent: DEFAULT_SETTINGS.accent });
  });

  it('allows the origins the owner added, and still refuses others', async () => {
    expect(await corsFor('https://family.example')).not.toBe('https://family.example');
    await updateSettings({
      allowedOrigins: [DEFAULT_SETTINGS.allowedOrigins[0]!, 'https://family.example'],
    });
    expect(await corsFor('https://family.example')).toBe('https://family.example');
    expect(await corsFor('https://famic.axonpack.dev')).toBe('https://famic.axonpack.dev');
  });

  it('refuses uploads and drops the capability when attachments are off', async () => {
    const { token } = await signUp('att');
    const device = await registerDevice(token);
    await updateSettings({ attachments: false });
    expect(capabilitiesOf(await loadSettings())).not.toContain('attachments');

    const response = await app.handle(
      new Request(`http://famic.test/attachments?to=${device.id}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/octet-stream' },
        body: new Uint8Array(1000),
      }),
    );
    expect(response.status).toBe(403);
    expect((await call('GET', '/health')).status).toBe(200);
  });
});

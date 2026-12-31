import { describe, expect, it } from 'vitest';

import { DEFAULT_SETTINGS } from '../services/center-settings.service';
import { runRetention } from '../services/retention.service';
import { admin, operatorToken } from './admin.fixture';
import { signUp } from './api.fixture';

describe('admin settings, health and usage', () => {
  it('reads the defaults and saves a patch, with an audit row', async () => {
    const token = await operatorToken();
    expect((await admin('GET', '/settings', { token })).body).toEqual(DEFAULT_SETTINGS);

    const patched = await admin('PATCH', '/settings', {
      token,
      body: { name: 'Rahman family', attachments: false, slug: 'sneaky' },
    });
    expect(patched.status).toBe(200);
    expect(patched.body).toMatchObject({ name: 'Rahman family', attachments: false, slug: null });

    const meta = await admin('GET', '/meta');
    expect(meta.body.name).toBe('Rahman family');
    expect(meta.body.capabilities).not.toContain('attachments');

    const { body } = await admin('GET', '/audit', { token });
    expect(body.entries[0]).toMatchObject({ action: 'settings', detail: 'name, attachments' });

    const bad = await admin('PATCH', '/settings', { token, body: { maxUploadBytes: -1 } });
    expect(bad.status).toBe(400);
    for (const retentionDays of [0, 366])
      expect((await admin('PATCH', '/settings', { token, body: { retentionDays } })).status).toBe(
        400,
      );
    const kept = await admin('PATCH', '/settings', { token, body: { retentionDays: 365 } });
    expect(kept.body.retentionDays).toBe(365);
  });

  it('reports health and usage', async () => {
    const token = await operatorToken();
    await signUp('usage');
    const health = await admin('GET', '/health', { token });
    // Tests run on the local files driver; no retention pass has run yet.
    expect(health.body).toMatchObject({
      database: true,
      migrated: true,
      storage: true,
      cronLastRunAt: null,
    });
    expect((await runRetention()).ok).toBe(true);
    const after = await admin('GET', '/health', { token });
    expect(after.body.cronLastRunAt).toBeGreaterThan(Date.now() - 60_000);
    const usage = await admin('GET', '/usage', { token });
    expect(usage.body.members).toBeGreaterThanOrEqual(1);
    expect(usage.body.databaseBytes).toBeGreaterThan(0);
  });
});

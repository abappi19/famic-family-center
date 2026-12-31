import { afterEach, describe, expect, it } from 'vitest';

import { DEFAULT_SETTINGS, settingsNow } from '../services/center-settings.service';

afterEach(() => {
  delete process.env.FAMIC_UPLOADS;
  delete process.env.FAMIC_UPLOAD_CAP;
});

describe('upload limits from the environment', () => {
  it('leaves the defaults alone when nothing is set', () => {
    expect(settingsNow().attachments).toBe(true);
    expect(settingsNow().maxUploadBytes).toBe(DEFAULT_SETTINGS.maxUploadBytes);
  });

  it('turns attachments off with FAMIC_UPLOADS=off', () => {
    process.env.FAMIC_UPLOADS = 'off';
    expect(settingsNow().attachments).toBe(false);
  });

  it('caps uploads at the file limit plus 1 MB, never above the default', () => {
    process.env.FAMIC_UPLOAD_CAP = '10';
    expect(settingsNow().maxUploadBytes).toBe(11 * 1024 * 1024);
    process.env.FAMIC_UPLOAD_CAP = '49';
    expect(settingsNow().maxUploadBytes).toBe(DEFAULT_SETTINGS.maxUploadBytes);
  });
});

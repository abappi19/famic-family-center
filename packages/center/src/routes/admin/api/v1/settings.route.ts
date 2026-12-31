import { Elysia } from 'elysia';

import { audit } from '../../../../services/admin/audit.service';
import { loadSettings, updateSettings } from '../../../../services/center-settings.service';
import { settingsPatchBody } from '../../../../schemas/admin.schema';

export const settingsRoute = new Elysia()
  .get('/settings', () => loadSettings())
  .patch(
    '/settings',
    async ({ body }) => {
      const settings = await updateSettings(body);
      await audit('settings', Object.keys(body).join(', ') || null);
      return settings;
    },
    { body: settingsPatchBody },
  );

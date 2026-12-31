import { Elysia } from 'elysia';

import { audit } from '../../../../services/admin/audit.service';
import { checkSetupToken } from '../../../../services/admin/operator.service';
import { runCenterSetup } from '../../../../services/center-setup.service';
import { setupBody } from '../../../../schemas/admin.schema';

/**
 * The deploy CLI's first call: proves the token, then runs the runtime's migrations and setup hook.
 * The contract gives no reply shape, so it answers `{ ok: true }`.
 */
export const setupRoute = new Elysia().post(
  '/setup',
  async ({ body }) => {
    await checkSetupToken(body.setupToken);
    await runCenterSetup();
    await audit('setup');
    return { ok: true };
  },
  { body: setupBody },
);

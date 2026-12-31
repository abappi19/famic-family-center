import { Elysia } from 'elysia';

import { audit } from '../../../../services/admin/audit.service';
import { claimCenter } from '../../../../services/admin/operator.service';
import { claimBody } from '../../../../schemas/admin.schema';

/** Spends the setup token, sets the operator password and signs the operator in. */
export const claimRoute = new Elysia().post(
  '/claim',
  async ({ body }) => {
    const session = await claimCenter(body.setupToken, body.operatorPassword);
    await audit('claim');
    return session;
  },
  { body: claimBody },
);

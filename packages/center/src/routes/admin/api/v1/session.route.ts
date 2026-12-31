import { Elysia, status } from 'elysia';

import { audit } from '../../../../services/admin/audit.service';
import {
  checkOperatorPassword,
  createOperatorSession,
} from '../../../../services/admin/operator.service';
import { clientIp } from '../../../../services/rate-limit.service';
import { adminSessionBody } from '../../../../schemas/admin.schema';

/** Operator password to a 12-hour token. The center-wide limit holds against many addresses. */
export const sessionRoute = new Elysia().post(
  '/session',
  async ({ body, headers, request, server }) => {
    if (!(await checkOperatorPassword(body.operatorPassword))) {
      await audit('session.failed', clientIp({ request, headers, server }));
      throw status(401, { error: 'Wrong operator password' });
    }
    await audit('session');
    return createOperatorSession();
  },
  { body: adminSessionBody },
);

import { ADMIN_API_PREFIX } from '@famic/shared';
import { Elysia, status } from 'elysia';

import { requireAdmin } from '../../../../services/admin/admin-access.service';
import type { CenterEndpoints } from '../../../../services/descriptor.service';
import { auditRoute } from './audit.route';
import { claimRoute } from './claim.route';
import { claimsRoute } from './claims.route';
import { familiesRoute } from './families.route';
import { healthRoute } from './health.route';
import { metaRoute } from './meta.route';
import { sessionRoute } from './session.route';
import { settingsRoute } from './settings.route';
import { setupRoute } from './setup.route';
import { usageRoute } from './usage.route';

/** Everything after it needs an admin's session, or (until the operator login goes) an operator token. */
const adminGuard = new Elysia({ name: 'admin-guard' }).onBeforeHandle(
  { as: 'scoped' },
  ({ headers }) => requireAdmin(headers.authorization),
);

/** The center's admin API (PLAN 5.1), called from the panel in the browser and the deploy CLI. */
export const adminRoutes = (endpoints: CenterEndpoints) =>
  new Elysia({ prefix: ADMIN_API_PREFIX })
    // A custom header makes every write a preflighted request, which only the panel's origins pass.
    .onBeforeHandle(({ request, headers }) => {
      if (request.method !== 'GET' && headers['x-famic-admin'] !== '1') {
        throw status(403, { error: 'Admin writes need the X-Famic-Admin: 1 header' });
      }
    })
    .use(metaRoute)
    .use(setupRoute)
    .use(claimRoute)
    .use(sessionRoute)
    .use(familiesRoute(endpoints))
    .use(claimsRoute(endpoints))
    .use(adminGuard)
    .use(settingsRoute)
    .use(healthRoute)
    .use(usageRoute)
    .use(auditRoute);

import { Elysia } from 'elysia';

import type { CenterEndpoints } from '../../../../services/descriptor.service';
import { audit } from '../../../../services/admin/audit.service';
import { adminFamilyInvite } from '../../../../services/admin/owner-invite.service';
import { centerFamilyBody } from '../../../../schemas/admin.schema';

/**
 * The center's one family: the first call reserves it, later calls invite into the same family.
 * Mounted before the operator guard, as the deploy CLI calls it with the setup token instead.
 */
export const familiesRoute = (endpoints: CenterEndpoints) =>
  new Elysia().post(
    '/families',
    async ({ body, headers }) => {
      const reply = await adminFamilyInvite(body, headers.authorization, endpoints.api);
      await audit('family.invite', reply.familyId);
      return reply;
    },
    { body: centerFamilyBody },
  );

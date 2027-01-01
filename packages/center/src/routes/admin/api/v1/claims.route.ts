import { Elysia } from 'elysia';

import type { CenterEndpoints } from '../../../../services/descriptor.service';
import { audit } from '../../../../services/admin/audit.service';
import { claimInvite } from '../../../../services/admin/claim-invite.service';
import { memberClaimBody } from '../../../../schemas/admin.schema';

/**
 * Members who joined with a password and have no Google account: the list, and a claim code for
 * one. The deploy CLI calls it with the setup token, so it is mounted before the admin guard.
 */
export const claimsRoute = (endpoints: CenterEndpoints) =>
  new Elysia().post(
    '/claims',
    async ({ body }) => {
      const reply = await claimInvite(body, endpoints.api);
      if (body.userId) await audit('member.claim', body.userId);
      return reply;
    },
    { body: memberClaimBody },
  );

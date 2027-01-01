import { type Static, type TSchema } from '@sinclair/typebox';

import {
  adminSessionBody,
  centerFamilyBody,
  claimBody,
  memberClaimBody,
  settingsPatchBody,
  setupBody,
} from '@famic/center/schemas/admin.schema';
import { requireAdmin } from '@famic/center/services/admin/admin-access.service';
import { audit, listAudit } from '@famic/center/services/admin/audit.service';
import {
  adminHealth,
  adminMeta,
  adminUsage,
} from '@famic/center/services/admin/center-status.service';
import {
  checkOperatorPassword,
  checkSetupToken,
  claimCenter,
  createOperatorSession,
} from '@famic/center/services/admin/operator.service';
import { claimInvite } from '@famic/center/services/admin/claim-invite.service';
import { adminFamilyInvite } from '@famic/center/services/admin/owner-invite.service';
import { loadSettings, updateSettings } from '@famic/center/services/center-settings.service';
import { runCenterSetup } from '@famic/center/services/center-setup.service';
import type { CenterEndpoints } from '@famic/center/services/descriptor.service';
import { status } from '@famic/center/utils/http-error.util';
import { ADMIN_API_PREFIX } from '@famic/shared';

import { route } from '../_shared/handler';

type Spec<B extends TSchema | undefined> = {
  method: string;
  /** After `/admin/api/v1`. */
  path: string;
  body?: B;
  /** No admin needed: meta, setup, claim and session; families and claims check their own. */
  open?: boolean;
  handle(ctx: {
    request: Request;
    body: B extends TSchema ? Static<B> : undefined;
    ip: string;
  }): unknown;
};

/**
 * Elysia's `adminRoutes`: a write needs `X-Famic-Admin: 1`, and everything after the open routes
 * needs an admin's session or an operator token. Both run after validation and the rate budgets, as its
 * `onBeforeHandle` hooks do.
 */
const admin = <B extends TSchema | undefined = undefined>({ open, ...spec }: Spec<B>) =>
  route({
    method: spec.method,
    path: `${ADMIN_API_PREFIX}${spec.path}`,
    body: spec.body,
    handle: async (ctx) => {
      if (spec.method !== 'GET' && ctx.request.headers.get('x-famic-admin') !== '1')
        throw status(403, { error: 'Admin writes need the X-Famic-Admin: 1 header' });
      if (!open) await requireAdmin(ctx.request.headers.get('authorization'));
      return spec.handle(ctx as never);
    },
  });

export const adminRoutes = (endpoints: CenterEndpoints) => [
  admin({ method: 'GET', path: '/meta', open: true, handle: () => adminMeta() }),
  admin({
    method: 'POST',
    path: '/setup',
    open: true,
    body: setupBody,
    handle: async ({ body }) => {
      await checkSetupToken(body.setupToken);
      await runCenterSetup();
      await audit('setup');
      return { ok: true };
    },
  }),
  admin({
    method: 'POST',
    path: '/claim',
    open: true,
    body: claimBody,
    handle: async ({ body }) => {
      const session = await claimCenter(body.setupToken, body.operatorPassword);
      await audit('claim');
      return session;
    },
  }),
  admin({
    method: 'POST',
    path: '/session',
    open: true,
    body: adminSessionBody,
    handle: async ({ body, ip }) => {
      if (!(await checkOperatorPassword(body.operatorPassword))) {
        await audit('session.failed', ip);
        throw status(401, { error: 'Wrong operator password' });
      }
      await audit('session');
      return createOperatorSession();
    },
  }),
  admin({ method: 'GET', path: '/settings', handle: () => loadSettings() }),
  admin({
    method: 'PATCH',
    path: '/settings',
    body: settingsPatchBody,
    handle: async ({ body }) => {
      const settings = await updateSettings(body);
      await audit('settings', Object.keys(body).join(', ') || null);
      return settings;
    },
  }),
  admin({ method: 'GET', path: '/health', handle: () => adminHealth() }),
  admin({ method: 'GET', path: '/usage', handle: () => adminUsage() }),
  admin({ method: 'GET', path: '/audit', handle: () => listAudit() }),
  admin({
    method: 'POST',
    path: '/families',
    open: true,
    body: centerFamilyBody,
    handle: async ({ body, request }) => {
      const reply = await adminFamilyInvite(
        body,
        request.headers.get('authorization'),
        endpoints.api,
      );
      await audit('family.invite', reply.familyId);
      return reply;
    },
  }),
  admin({
    method: 'POST',
    path: '/claims',
    open: true,
    body: memberClaimBody,
    handle: async ({ body }) => {
      const reply = await claimInvite(body, endpoints.api);
      if (body.userId) await audit('member.claim', body.userId);
      return reply;
    },
  }),
];

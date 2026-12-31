import {
  ADMIN_API_PREFIX,
  type AdminAuditResponse,
  type AdminClaimRequest,
  type AdminCreateFamilyRequest,
  type AdminCreateFamilyResponse,
  type AdminGatewayRegisterResponse,
  type AdminHealth,
  type AdminMeta,
  type AdminSessionRequest,
  type AdminSetupRequest,
  type AdminSettingsPatch,
  type AdminTokenResponse,
  type AdminUsage,
} from '../admin-api.type';
import type { CenterSettings } from '../admin-api.type';
import type { CenterDescriptor } from '../descriptor.type';
import { PANEL_PROTOCOL } from './add-center.util';
import { HttpError, http } from './http.util';

/** The descriptor path (D22). */
const CENTER_PATH = '/famic-center';

/**
 * Which center to call and as whom. `token` is the member session of a family admin (U1), sent as
 * the same bearer the app uses; until P8 an operator token also passes. Null for the open routes.
 */
export type CenterRef = { apiUrl: string; token: string | null };

/** A center's `/admin/api/v1`. Every call carries the session, and every write `X-Famic-Admin: 1`. */
export type CenterAdminApi = {
  descriptor: (c: CenterRef) => Promise<CenterDescriptor>;
  setup: (c: CenterRef, body: AdminSetupRequest) => Promise<unknown>;
  claim: (c: CenterRef, body: AdminClaimRequest) => Promise<AdminTokenResponse>;
  meta: (c: CenterRef) => Promise<AdminMeta>;
  session: (c: CenterRef, body: AdminSessionRequest) => Promise<AdminTokenResponse>;
  settings: (c: CenterRef) => Promise<CenterSettings>;
  patchSettings: (c: CenterRef, body: AdminSettingsPatch) => Promise<CenterSettings>;
  health: (c: CenterRef) => Promise<AdminHealth>;
  usage: (c: CenterRef) => Promise<AdminUsage>;
  audit: (c: CenterRef) => Promise<AdminAuditResponse>;
  registerGateway: (c: CenterRef) => Promise<AdminGatewayRegisterResponse>;
  createFamily: (
    c: CenterRef,
    body: AdminCreateFamilyRequest,
  ) => Promise<AdminCreateFamilyResponse>;
};

// `x-famic-protocol` lets a newer center refuse an old panel with 426 instead of misreading it.
const call = <T>(c: CenterRef, path: string, method = 'GET', body?: unknown) =>
  http<T>(`${c.apiUrl.replace(/\/+$/, '')}${ADMIN_API_PREFIX}${path}`, {
    method,
    body,
    headers: {
      'x-famic-admin': '1',
      'x-famic-protocol': String(PANEL_PROTOCOL),
      ...(c.token ? { authorization: `Bearer ${c.token}` } : null),
    },
  });

export const centerAdminClient: CenterAdminApi = {
  descriptor: async (c) => {
    const base = c.apiUrl.replace(/\/+$/, '');
    try {
      return await http<CenterDescriptor>(`${base}${CENTER_PATH}`);
    } catch (e) {
      // Old famic-api deployments only serve the well-known path.
      if (!(e instanceof HttpError && e.status === 404)) throw e;
      return http<CenterDescriptor>(`${base}/.well-known/famic-center`);
    }
  },
  setup: (c, body) => call(c, '/setup', 'POST', body),
  claim: (c, body) => call(c, '/claim', 'POST', body),
  meta: (c) => call(c, '/meta'),
  session: (c, body) => call(c, '/session', 'POST', body),
  settings: (c) => call(c, '/settings'),
  patchSettings: (c, body) => call(c, '/settings', 'PATCH', body),
  health: (c) => call(c, '/health'),
  usage: (c) => call(c, '/usage'),
  audit: (c) => call(c, '/audit'),
  registerGateway: (c) => call(c, '/gateway/register', 'POST', {}),
  createFamily: (c, body) => call(c, '/families', 'POST', body),
};

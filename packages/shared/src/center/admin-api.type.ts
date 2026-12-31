/** A center's admin API under `/admin/api/v1` (PLAN 5). It needs a family admin's member session (U1; an operator token until P8), and writes `X-Famic-Admin: 1`. */
import type { CenterCapability } from './descriptor.type';

export const ADMIN_API_PREFIX = '/admin/api/v1';

/** `GET /meta`: what the panel needs to add a center and to hide what an older one can't do. */
export type AdminMeta = {
  centerId: string;
  name: string;
  version: string;
  protocol: { min: number; max: number };
  capabilities: CenterCapability[];
  /** False until `claim` burns the setup token. */
  claimed: boolean;
};

/** `POST /setup` */
export type AdminSetupRequest = { setupToken: string };
/** `POST /claim` */
export type AdminClaimRequest = { setupToken: string; operatorPassword: string };
/** `POST /session` */
export type AdminSessionRequest = { operatorPassword: string };
/** Reply of `claim` and `session`; the token lives 12 hours. */
export type AdminTokenResponse = { operatorToken: string; expiresAt: number };

/** `GET` and `PATCH /settings` (PLAN 5.3). PATCH takes any subset. */
export type CenterSettings = {
  name: string;
  slug: string | null;
  icon: string | null;
  accent: string;
  description: string;
  signup: 'open' | 'invite';
  createFamily: 'anyone' | 'operator';
  families: 'single' | 'multi';
  maxMembers: number;
  attachments: boolean;
  maxUploadBytes: number;
  retentionDays: number;
  pushGateway: boolean;
  allowedOrigins: string[];
  gifs: boolean;
  linkPreviews: boolean;
};
export type AdminSettingsPatch = Partial<CenterSettings>;

/** `GET /health` */
export type AdminHealth = {
  database: boolean;
  migrated: boolean;
  realtime: boolean | null;
  storage: boolean | null;
  pushGateway: boolean | null;
  registryMatches: boolean | null;
  clockSkewMs: number | null;
  cronLastRunAt: number | null;
  warnings: string[];
};

/** `GET /usage`: bytes and counts, with the plan's limits where the center knows them. */
export type AdminUsage = {
  databaseBytes: number;
  databaseLimitBytes: number | null;
  storageBytes: number | null;
  storageLimitBytes: number | null;
  egressEstimateBytes: number | null;
  pushesToday: number;
  pushesThisMonth: number;
  members: number;
  devices: number;
};

/** `GET /audit` */
export type AdminAuditEntry = { id: string; at: number; action: string; detail: string | null };
export type AdminAuditResponse = { entries: AdminAuditEntry[] };

/** `POST /gateway/register`: the center registers itself with famic-api; the body is empty. */
export type AdminGatewayRegisterResponse = { registered: boolean };

/** `POST /families` creates a family and returns the owner's invite. */
export type AdminCreateFamilyRequest = { name: string; setupToken?: string };
export type AdminInvite = { code: string; link: string; expiresAt: number | null };
export type AdminCreateFamilyResponse = { familyId: string; invite: AdminInvite };

/** `DELETE /center`: the body repeats the center's name as a guard. */
export type AdminDeleteCenterRequest = { confirmName: string };

/** famic-api's control plane under `/control/v1` (PLAN 5.1, 7.2): the slug registry, the push gateway, releases. */
import type { CenterDescriptor } from './descriptor.type';

export const CONTROL_API_PREFIX = '/control/v1';

/** `GET /f/:slug` (CORS open, cacheable 5 minutes). The client still fetches and checks the descriptor. */
export type SlugResolution = {
  apiUrl: string;
  centerId: string;
  publicKey: string;
  familyId?: string;
};

/** `POST /centers`: the center's descriptor, which famic-api re-fetches with a nonce and checks. */
export type RegisterCenterRequest = {
  apiUrl: string;
  slug?: string;
  contact?: string;
  claim: CenterDescriptor;
};
export type RegisterCenterResponse = { centerId: string; slug: string | null };

/** `GET /releases` */
export type ReleasesResponse = {
  app: { version: string; url: string; sha256: string | null } | null;
  center: { latest: string; minSupported: string };
  minVersions: { app: string; center: string };
};

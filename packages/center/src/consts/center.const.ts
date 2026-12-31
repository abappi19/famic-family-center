import pkg from '../../package.json';

/**
 * The center software's version, in the descriptor and the admin API. A release stamps it into the
 * bundles (`FAMIC_VERSION`, see `build.ts`); from a checkout it is the package's own version.
 */
export const CENTER_VERSION: string = process.env.FAMIC_VERSION || pkg.version;

/** The wire protocol versions this center speaks (`X-Famic-Protocol`). */
export const PROTOCOL = { min: 1, max: 1 } as const;

/** The descriptor's path, public and outside the per-IP wall like `/health`. */
export const DESCRIPTOR_PATH = '/.well-known/famic-center';

/**
 * The same descriptor where every center can serve it (D22): a Supabase Edge Function's name can't
 * start with a dot, so a center on Supabase has no `/.well-known`. Clients and the registry read
 * this one.
 */
export const FAMIC_CENTER_PATH = '/famic-center';

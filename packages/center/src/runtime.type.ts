import type { AnyElysia } from 'elysia';

import type { Drivers } from './drivers';
import type { CenterSetup } from './services/center-setup.service';
import type { CenterEndpoints } from './services/descriptor.service';

/** What an entry (Bun, Deno) hands `createApp`: its drivers and what its platform can serve. */
export type CenterRuntime = {
  /** Where clients reach this center, as its descriptor says. */
  endpoints: CenterEndpoints;
  /** Anything left out keeps today's default driver. */
  drivers: Partial<Drivers>;
  /** The platform keeps connections open: the `/ws` socket and the link-request event stream. */
  streams?: boolean;
  /** Paths a client below `MIN_CLIENT_VERSION` may still reach (the update check). */
  versionGateExempt?: string[];
  /** What `POST /admin/api/v1/setup` runs: embedded migrations and the platform's hook. */
  setup?: CenterSetup;
  /** Uploads (attachments, profile photos) handled at once; past it a client gets 503. Unset: no cap. */
  maxUploadsInFlight?: number;
  /** Routes only this runtime serves, mounted after the core's. */
  routes?: AnyElysia[];
};

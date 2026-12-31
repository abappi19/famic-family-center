/**
 * The lite family center: the whole core in one Bun process, for a server with 512 MB of memory.
 * Realtime is the `/ws` socket, files sit on the disk, rate limits live in memory, and push goes
 * through famic's gateway (the core's default drivers, apart from publish). Caddy in front serves
 * TLS and coturn serves TURN, both set up by `ffc`.
 */
import { createApp } from '@famic/center/app';
import { env } from '@famic/center/config/env.service';
import { bunPublish } from '@famic/center/drivers/publish/bun-publish.driver';
import { MAX_UPLOAD_BYTES } from '@famic/center/services/attachment.service';
import { runCenterSetup } from '@famic/center/services/center-setup.service';

import { migrations } from './migrations.macro' with { type: 'macro' };
import { startTimers } from './timers.service';

const api = env.publicUrl;
const realtime = `${api.replace(/^http/, 'ws').replace(/\/$/, '')}/ws`;

const app = createApp({
  endpoints: { api, realtime: { kind: 'ws', url: realtime } },
  drivers: { publish: bunPublish(() => app.server) },
  streams: true,
  // Two 25 MB uploads held at once is what the memory budget allows.
  maxUploadsInFlight: 2,
  setup: { migrations: migrations() },
});

// Before listening, so no request ever meets a schema older than the code.
await runCenterSetup();

app.listen({
  hostname: process.env.HOST ?? '127.0.0.1',
  port: env.port,
  // Room for one attachment; `app.ts` holds every other route to 2 MB.
  maxRequestBodySize: MAX_UPLOAD_BYTES + 1024,
});
startTimers();

console.log(`Famic center (lite) on http://${app.server?.hostname}:${app.server?.port}`);

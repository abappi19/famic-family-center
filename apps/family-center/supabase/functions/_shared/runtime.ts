/**
 * The Supabase runtime: drivers and endpoints, set once per isolate when a function's bundle loads,
 * and `serve`, which hands the shared handler to `Deno.serve`.
 */
import { noFiles } from '@famic/center/drivers/files/none-files.driver';
import { storageFiles } from '@famic/center/drivers/files/storage-files.driver';
import { passthroughImage } from '@famic/center/drivers/image/passthrough-image.driver';
import { setDrivers } from '@famic/center/drivers/index';
import { envKeys } from '@famic/center/drivers/keys/env-keys.driver';
import { postgresKv } from '@famic/center/drivers/kv/postgres-kv.driver';
import { realtimePublish } from '@famic/center/drivers/publish/realtime-publish.driver';
import { fcmPush } from '@famic/center/drivers/push/fcm-push.driver';
import { gatewayPush } from '@famic/center/drivers/push/gateway-push.driver';
import type { CenterEndpoints } from '@famic/center/services/descriptor.service';

import { createHandler, type Info, type Options, type Route } from './handler';

declare const Deno: {
  serve(handler: (request: Request, info: Info) => Promise<Response>): unknown;
};
declare const EdgeRuntime: { waitUntil(work: Promise<unknown>): void } | undefined;

const env = (name: string) => process.env[name] || undefined;

// SUPABASE_URL is how a function reaches the project (locally, the gateway container);
// FAMIC_PUBLIC_URL, set by the deploy CLI, is the API address devices use (`<url>/functions/v1`).
const supabaseUrl = env('SUPABASE_URL')!;
const api = env('FAMIC_PUBLIC_URL') ?? `${supabaseUrl}/functions/v1`;
const publicOrigin = new URL(api).origin;
const serviceKey = env('SUPABASE_SERVICE_ROLE_KEY');

export const endpoints: CenterEndpoints = {
  api,
  realtime: { kind: 'supabase', url: publicOrigin, anonKey: env('SUPABASE_ANON_KEY') ?? '' },
  // The project's region, set by the deploy CLI on a Supabase project.
  region: env('FAMIC_FUNCTION_REGION'),
};

const fcmAccount = env('FCM_SERVICE_ACCOUNT');

setDrivers({
  publish: realtimePublish,
  files: serviceKey
    ? storageFiles({
        url: supabaseUrl,
        serviceKey,
        bucket: 'famic-attachments',
        publicUrl: publicOrigin,
      })
    : noFiles,
  kv: postgresKv,
  image: passthroughImage,
  keys: envKeys,
  // The user's own center pushes straight to FCM with the service account the deploy set;
  // without one it keeps the gateway.
  push: fcmAccount ? fcmPush(fcmAccount) : gatewayPush(envKeys),
});

/** Work that must outlive the response, where Elysia's routes use `void`. */
export const waitUntil = (work: Promise<unknown>) =>
  typeof EdgeRuntime === 'undefined' ? void work : EdgeRuntime.waitUntil(work);

type Handler = ReturnType<typeof createHandler>;

/** `wrap` goes around the shared handler, as the admin function's CORS does. */
export function serve(
  routes: Route[],
  {
    wrap = (h) => h,
    ...options
  }: Omit<Options, 'waitUntil'> & { wrap?: (h: Handler) => Handler } = {},
) {
  Deno.serve(wrap(createHandler(routes, { ...options, waitUntil })));
}

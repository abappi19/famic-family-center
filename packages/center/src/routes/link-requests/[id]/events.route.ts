import { Elysia } from 'elysia';

import { findLinkRequest, linkRequestEvents } from '../../../services/link-request.service';

/**
 * The web client's push channel: one open connection instead of repeated requests. Only runtimes
 * that keep long connections open serve it (`CenterRuntime.streams`); elsewhere the long poll does.
 */
export const linkRequestEventsRoute = new Elysia({ prefix: '/link-requests/:id' }).get(
  '/events',
  async ({ params }) => {
    await findLinkRequest(params.id); // 404 for an unknown or expired id, before any stream starts
    return new Response(linkRequestEvents(params.id), {
      headers: {
        'content-type': 'text/event-stream',
        'cache-control': 'no-cache',
        'x-accel-buffering': 'no',
      },
    });
  },
);

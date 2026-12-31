import { createHash } from 'node:crypto';

/** Weak tag from the JSON of a body: 16 base64url characters of its sha1. */
export function etagFor(body: unknown): string {
  return `W/"${createHash('sha1').update(JSON.stringify(body)).digest('base64url').slice(0, 16)}"`;
}

/** `W/"x"` and `"x"` name the same content for a conditional GET. */
const strong = (tag: string) => tag.trim().replace(/^W\//, '');

/**
 * The headers to send with a GET body, and a bare 304 when the client's `If-None-Match` already has
 * it. `no-cache` lets a client keep the copy but ask again each time, which costs only the
 * check. Saves transfer, not database work.
 */
export function withEtag(request: Request, body: unknown) {
  const etag = etagFor(body);
  const headers = { etag, 'cache-control': 'private, no-cache' };
  const sent = request.headers.get('if-none-match');
  const same = sent?.split(',').some((tag) => tag.trim() === '*' || strong(tag) === strong(etag));
  return { headers, notModified: same ? new Response(null, { status: 304, headers }) : null };
}

/** The GET lists that send an ETag (SUPABASE.md 8.12), by Elysia route pattern. */
export const ETAG_ROUTES = new Set([
  '/families',
  '/families/:id',
  '/families/:id/devices',
  '/families/:id/invites',
  '/families/:id/relationships',
  '/devices',
  '/me',
  '/sharing/policies',
  '/sharing/access',
  '/users/:id/bundles',
  '/gifs/providers',
]);

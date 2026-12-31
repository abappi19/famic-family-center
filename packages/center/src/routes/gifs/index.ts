import { Elysia, status } from 'elysia';

import { authMiddleware } from '../../middlewares/auth.middleware';
import { configuredProviders, type GifProvider, searchGifs } from '../../services/gif.service';
import { gifQuery } from '../../schemas/gif.schema';

/** Results for a search don't change in minutes; private, since the provider sees the user's hash. */
const GIF_CACHE = 'private, max-age=300';

/**
 * GIF search through the server, so the providers see this server and a hashed id, never a device's
 * address or an account. With no key set, nothing is offered and the app hides its GIF button.
 */
export const gifRoutes = new Elysia({ prefix: '/gifs' })
  .use(authMiddleware)
  .get('/providers', () => ({ providers: configuredProviders() }))
  .get(
    '/search',
    async ({ user, set, query: { q = '', provider, pos = '' } }) => {
      const text = q.trim();
      if (!text) throw status(400, { error: 'Type something to search for' });
      return cached(set, await searchGifs(pick(provider), user.id, text, pos));
    },
    { query: gifQuery },
  )
  .get(
    '/trending',
    async ({ user, set, query: { provider, pos = '' } }) => {
      return cached(set, await searchGifs(pick(provider), user.id, '', pos));
    },
    { query: gifQuery },
  );

/** Sets the cache header on a good answer only, so an error is never kept. */
function cached<T>(set: { headers: Record<string, unknown> | undefined }, result: T) {
  (set.headers ??= {})['cache-control'] = GIF_CACHE;
  return result;
}

function pick(wanted?: GifProvider): GifProvider {
  const available = configuredProviders();
  const chosen = wanted ?? available[0];
  if (!chosen || !available.includes(chosen)) throw status(404, { error: 'GIFs are not set up' });
  return chosen;
}

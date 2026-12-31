import { gifQuery } from '@famic/center/schemas/gif.schema';
import {
  configuredProviders,
  type GifProvider,
  searchGifs,
} from '@famic/center/services/gif.service';
import { status } from '@famic/center/utils/http-error.util';

import { route } from '../_shared/handler';
import { serve } from '../_shared/runtime';

/** Results for a search don't change in minutes; private, since the provider sees the user's hash. */
const GIF_CACHE = 'private, max-age=300';

function pick(wanted?: GifProvider): GifProvider {
  const available = configuredProviders();
  const chosen = wanted ?? available[0];
  if (!chosen || !available.includes(chosen)) throw status(404, { error: 'GIFs are not set up' });
  return chosen;
}

/** Sets the cache header on a good answer only, so an error is never kept. */
function cached<T>(set: { headers: Record<string, string> }, result: T) {
  set.headers['cache-control'] = GIF_CACHE;
  return result;
}

serve([
  route({
    method: 'GET',
    path: '/gifs/providers',
    auth: true,
    handle: () => ({ providers: configuredProviders() }),
  }),
  route({
    method: 'GET',
    path: '/gifs/search',
    auth: true,
    query: gifQuery,
    handle: async ({ auth, set, query: { q = '', provider, pos = '' } }) => {
      const text = q.trim();
      if (!text) throw status(400, { error: 'Type something to search for' });
      return cached(set, await searchGifs(pick(provider), auth.user.id, text, pos));
    },
  }),
  route({
    method: 'GET',
    path: '/gifs/trending',
    auth: true,
    query: gifQuery,
    handle: async ({ auth, set, query: { provider, pos = '' } }) =>
      cached(set, await searchGifs(pick(provider), auth.user.id, '', pos)),
  }),
]);

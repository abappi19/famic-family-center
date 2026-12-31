import { createHash } from 'node:crypto';

import { env } from '../config/env.service';
import { settingsNow } from './center-settings.service';
import { status } from '../utils/http-error.util';

export type GifProvider = 'giphy' | 'tenor';

/** What the picker needs and nothing else: the first `media` entry that fits is what gets sent. */
export type Gif = {
  id: string;
  provider: GifProvider;
  title: string;
  width: number;
  height: number;
  preview: string;
  media: { url: string; mime: string; size: number }[];
};

export type GifPage = { gifs: Gif[]; next: string | null };

const LIMIT = 24;
const TIMEOUT_MS = 5_000;

const keys: Record<GifProvider, () => string | undefined> = {
  giphy: () => env.giphyKey,
  tenor: () => env.tenorKey,
};

/** The providers with a key, or none when the owner turned GIFs off. */
export function configuredProviders(): GifProvider[] {
  if (!settingsNow().gifs) return [];
  return (Object.keys(keys) as GifProvider[]).filter((provider) => keys[provider]());
}

/** A stable id per user that is not the user: the provider can tell searches apart, not people. */
const hashed = (userId: string) =>
  createHash('sha256').update(`famic-gif:${userId}`).digest('hex').slice(0, 32);

async function getJson(url: URL): Promise<any> {
  const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) }).catch(() => null);
  if (!response?.ok) throw status(502, { error: 'GIF search is not available right now' });
  return response.json();
}

const num = (value: unknown) => Number(value) || 0;

/** PG-13 or lower on both providers. */
async function giphy(userId: string, query: string, pos: string): Promise<GifPage> {
  const url = new URL(`https://api.giphy.com/v1/gifs/${query ? 'search' : 'trending'}`);
  url.searchParams.set('api_key', env.giphyKey!);
  url.searchParams.set('rating', 'pg-13');
  url.searchParams.set('limit', String(LIMIT));
  url.searchParams.set('offset', pos || '0');
  url.searchParams.set('random_id', hashed(userId));
  if (query) url.searchParams.set('q', query);
  const json = await getJson(url);

  const gifs: Gif[] = (json.data ?? []).map((item: any): Gif => {
    const small = item.images.fixed_width ?? item.images.original;
    return {
      id: String(item.id),
      provider: 'giphy',
      title: String(item.title ?? ''),
      width: num(small.width),
      height: num(small.height),
      preview: (item.images.fixed_width_small ?? small).webp ?? small.url,
      media: [
        { url: small.mp4, mime: 'video/mp4', size: num(small.mp4_size) },
        { url: small.webp, mime: 'image/webp', size: num(small.webp_size) },
        { url: small.url, mime: 'image/gif', size: num(small.size) },
      ].filter((m) => m.url),
    };
  });
  const { offset = 0, count = 0, total_count: total = 0 } = json.pagination ?? {};
  const next = num(offset) + num(count);
  return { gifs, next: next < num(total) && count ? String(next) : null };
}

async function tenor(query: string, pos: string): Promise<GifPage> {
  const url = new URL(`https://tenor.googleapis.com/v2/${query ? 'search' : 'featured'}`);
  url.searchParams.set('key', env.tenorKey!);
  url.searchParams.set('client_key', 'famic');
  // Tenor's "low" filter is G to PG-13.
  url.searchParams.set('contentfilter', 'low');
  url.searchParams.set('media_filter', 'tinygif,tinymp4,gif');
  url.searchParams.set('limit', String(LIMIT));
  if (pos) url.searchParams.set('pos', pos);
  if (query) url.searchParams.set('q', query);
  const json = await getJson(url);

  const gifs: Gif[] = (json.results ?? []).map((item: any): Gif => {
    const formats = item.media_formats ?? {};
    const small = formats.tinygif ?? formats.gif;
    const [width, height] = small?.dims ?? [0, 0];
    return {
      id: String(item.id),
      provider: 'tenor',
      title: String(item.content_description ?? item.title ?? ''),
      width: num(width),
      height: num(height),
      preview: small?.url,
      media: [
        { ...formats.tinymp4, mime: 'video/mp4' },
        { ...formats.tinygif, mime: 'image/gif' },
        { ...formats.gif, mime: 'image/gif' },
      ]
        .filter((m) => m.url)
        .map((m) => ({ url: m.url, mime: m.mime, size: num(m.size) })),
    };
  });
  return { gifs: gifs.filter((gif) => gif.preview), next: json.next || null };
}

export const searchGifs = (provider: GifProvider, userId: string, query: string, pos: string) =>
  provider === 'giphy' ? giphy(userId, query, pos) : tenor(query, pos);

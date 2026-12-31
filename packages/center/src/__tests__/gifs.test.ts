import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { call, signUp } from './api.fixture';

const giphyBody = {
  data: [
    {
      id: 'g1',
      title: 'wave',
      images: {
        fixed_width: {
          width: '200',
          height: '150',
          url: 'https://media.giphy.com/g1.gif',
          size: '900000',
          webp: 'https://media.giphy.com/g1.webp',
          webp_size: '300000',
          mp4: 'https://media.giphy.com/g1.mp4',
          mp4_size: '50000',
        },
        fixed_width_small: { webp: 'https://media.giphy.com/g1-small.webp' },
      },
    },
  ],
  pagination: { total_count: 100, count: 1, offset: 0 },
};

const tenorBody = {
  next: 'abc',
  results: [
    {
      id: 't1',
      content_description: 'cat',
      media_formats: {
        tinygif: { url: 'https://media.tenor.com/t1.gif', dims: [220, 124], size: 400000 },
        tinymp4: { url: 'https://media.tenor.com/t1.mp4', dims: [220, 124], size: 40000 },
      },
    },
  ],
};

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  process.env.GIPHY_API_KEY = 'gk';
  process.env.TENOR_API_KEY = 'tk';
  fetchMock = vi.fn(async (url: URL) =>
    Response.json(url.hostname.includes('giphy') ? giphyBody : tenorBody),
  );
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  delete process.env.GIPHY_API_KEY;
  delete process.env.TENOR_API_KEY;
  vi.unstubAllGlobals();
});

describe('GIF proxy', () => {
  it('needs a signed-in user', async () => {
    expect((await call('GET', '/gifs/trending')).status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('lists only the providers with a key', async () => {
    const { token } = await signUp();
    expect((await call('GET', '/gifs/providers', { token })).body.providers).toEqual([
      'giphy',
      'tenor',
    ]);
    delete process.env.TENOR_API_KEY;
    expect((await call('GET', '/gifs/providers', { token })).body.providers).toEqual(['giphy']);
    delete process.env.GIPHY_API_KEY;
    expect((await call('GET', '/gifs/providers', { token })).body.providers).toEqual([]);
  });

  it('is 404 when no key is set, or the provider asked for has none', async () => {
    const { token } = await signUp();
    delete process.env.TENOR_API_KEY;
    expect((await call('GET', '/gifs/trending?provider=tenor', { token })).status).toBe(404);
    delete process.env.GIPHY_API_KEY;
    expect((await call('GET', '/gifs/trending', { token })).status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('maps a GIPHY search and asks for PG-13 with a hashed user id', async () => {
    const { token, user } = await signUp();
    const { status, body } = await call('GET', '/gifs/search?q=wave&provider=giphy', { token });
    expect(status).toBe(200);
    expect(body.gifs[0]).toEqual({
      id: 'g1',
      provider: 'giphy',
      title: 'wave',
      width: 200,
      height: 150,
      preview: 'https://media.giphy.com/g1-small.webp',
      media: [
        { url: 'https://media.giphy.com/g1.mp4', mime: 'video/mp4', size: 50000 },
        { url: 'https://media.giphy.com/g1.webp', mime: 'image/webp', size: 300000 },
        { url: 'https://media.giphy.com/g1.gif', mime: 'image/gif', size: 900000 },
      ],
    });
    expect(body.next).toBe('1');
    const url = fetchMock.mock.calls[0]![0] as URL;
    expect(url.pathname).toBe('/v1/gifs/search');
    expect(url.searchParams.get('rating')).toBe('pg-13');
    expect(url.searchParams.get('q')).toBe('wave');
    expect(url.searchParams.get('random_id')).toMatch(/^[0-9a-f]{32}$/);
    expect(url.toString()).not.toContain(user.id);
  });

  it('maps Tenor trending and passes its content filter', async () => {
    const { token } = await signUp();
    const { body } = await call('GET', '/gifs/trending?provider=tenor&pos=x', { token });
    expect(body.next).toBe('abc');
    expect(body.gifs[0]).toMatchObject({
      id: 't1',
      provider: 'tenor',
      width: 220,
      height: 124,
      preview: 'https://media.tenor.com/t1.gif',
    });
    expect(body.gifs[0].media[0]).toEqual({
      url: 'https://media.tenor.com/t1.mp4',
      mime: 'video/mp4',
      size: 40000,
    });
    const url = fetchMock.mock.calls[0]![0] as URL;
    expect(url.pathname).toBe('/v2/featured');
    expect(url.searchParams.get('contentfilter')).toBe('low');
    expect(url.searchParams.get('pos')).toBe('x');
  });

  it('refuses an empty search and reports a provider outage as 502', async () => {
    const { token } = await signUp();
    expect((await call('GET', '/gifs/search?q=%20', { token })).status).toBe(400);
    fetchMock.mockResolvedValueOnce(new Response('no', { status: 500 }));
    expect((await call('GET', '/gifs/trending', { token })).status).toBe(502);
  });
});

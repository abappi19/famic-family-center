import { describe, expect, it } from 'vitest';

import {
  type Deps,
  fetchLinkPreview,
  isBlockedIp,
  parseMeta,
  PreviewError,
} from '../services/link-preview.service';

import { call, signUp } from './api.fixture';

const html = (head: string) => `<html><head>${head}</head><body></body></html>`;

/** Hosts map to addresses; pages map to responses. Nothing touches the network. */
function fakeDeps(
  hosts: Record<string, string[]>,
  pages: Record<string, () => Response>,
  seen: string[] = [],
): Deps {
  return {
    resolve: async (host) => hosts[host] ?? [],
    fetch: async (input) => {
      const url = String(input);
      seen.push(url);
      const page = pages[url];
      return page ? page() : new Response('', { status: 404 });
    },
  };
}

const page = (body: string) => () =>
  new Response(body, { headers: { 'content-type': 'text/html' } });

describe('isBlockedIp', () => {
  it.each([
    '127.0.0.1',
    '10.1.2.3',
    '172.16.0.1',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '224.0.0.1',
    '::1',
    '::',
    'fd00::1',
    'fe80::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
  ])('blocks %s', (ip) => expect(isBlockedIp(ip)).toBe(true));

  it.each(['93.184.216.34', '8.8.8.8', '172.32.0.1', '2606:4700:4700::1111'])('allows %s', (ip) =>
    expect(isBlockedIp(ip)).toBe(false),
  );
});

describe('parseMeta', () => {
  it('prefers Open Graph, falls back to Twitter and the plain tags, decodes entities', () => {
    const base = new URL('https://example.com/a/b');
    expect(
      parseMeta(
        html(`<title>Plain</title>
          <meta name="description" content="Plain desc">
          <meta property="og:title" content="Tom &amp; Jerry">
          <meta property="og:site_name" content="Example">
          <meta content="/img.png" property="og:image">`),
        base,
      ),
    ).toEqual({
      title: 'Tom & Jerry',
      description: 'Plain desc',
      siteName: 'Example',
      image: 'https://example.com/img.png',
    });
    expect(
      parseMeta(html('<meta name="twitter:title" content="T"><title>X</title>'), base).title,
    ).toBe('T');
    expect(parseMeta(html('<title> Only title </title>'), base).title).toBe('Only title');
  });
});

describe('fetchLinkPreview', () => {
  it('returns the preview with the thumbnail inlined', async () => {
    const deps = fakeDeps(
      { 'example.com': ['93.184.216.34'] },
      {
        'https://example.com/': page(
          html(
            '<meta property="og:title" content="Hi"><meta property="og:image" content="/i.png">',
          ),
        ),
        'https://example.com/i.png': () =>
          new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/png' } }),
      },
    );
    const preview = await fetchLinkPreview('https://example.com/', deps);
    expect(preview).toEqual({
      url: 'https://example.com/',
      title: 'Hi',
      thumb: 'data:image/png;base64,AQID',
    });
  });

  it('drops a thumbnail that is too big or not an image', async () => {
    const big = new Uint8Array(200 * 1024);
    const deps = fakeDeps(
      { 'example.com': ['93.184.216.34'] },
      {
        'https://example.com/': page(html('<meta property="og:image" content="/i.png">')),
        'https://example.com/i.png': () =>
          new Response(big, { headers: { 'content-type': 'image/png' } }),
      },
    );
    expect((await fetchLinkPreview('https://example.com/', deps)).thumb).toBeUndefined();
  });

  it('refuses non-http schemes and private literals without requesting them', async () => {
    const seen: string[] = [];
    const deps = fakeDeps({}, {}, seen);
    for (const link of [
      'file:///etc/passwd',
      'ftp://example.com/',
      'http://127.0.0.1/',
      'http://169.254.169.254/latest/meta-data/',
      'http://[::1]/',
      'http://10.0.0.5:8080/',
      'https://example.com:6379/',
      'not a url',
    ])
      await expect(fetchLinkPreview(link, deps)).rejects.toMatchObject({ blocked: true });
    expect(seen).toEqual([]);
  });

  it('refuses a name that resolves to a private address', async () => {
    const seen: string[] = [];
    const deps = fakeDeps({ 'evil.test': ['93.184.216.34', '10.0.0.1'] }, {}, seen);
    await expect(fetchLinkPreview('https://evil.test/', deps)).rejects.toMatchObject({
      blocked: true,
    });
    expect(seen).toEqual([]);
  });

  it('checks every redirect hop', async () => {
    const seen: string[] = [];
    const deps = fakeDeps(
      { 'a.test': ['93.184.216.34'], 'inner.test': ['192.168.0.9'] },
      {
        'https://a.test/': () =>
          new Response(null, { status: 302, headers: { location: 'https://inner.test/admin' } }),
      },
      seen,
    );
    await expect(fetchLinkPreview('https://a.test/', deps)).rejects.toMatchObject({
      blocked: true,
    });
    expect(seen).toEqual(['https://a.test/']);
  });

  it('follows at most three redirects', async () => {
    const hop = (to: string) => () =>
      new Response(null, { status: 301, headers: { location: to } });
    const deps = fakeDeps(
      { 'a.test': ['93.184.216.34'] },
      {
        'https://a.test/': hop('https://a.test/1'),
        'https://a.test/1': hop('https://a.test/2'),
        'https://a.test/2': hop('https://a.test/3'),
        'https://a.test/3': hop('https://a.test/4'),
        'https://a.test/4': page(html('<title>x</title>')),
      },
    );
    await expect(fetchLinkPreview('https://a.test/', deps)).rejects.toBeInstanceOf(PreviewError);
  });
});

describe('GET /link-preview', () => {
  it('needs a signed-in user', async () => {
    expect((await call('GET', '/link-preview?url=https://example.com')).status).toBe(401);
  });

  it('answers 400 for a link that points inside', async () => {
    const { token } = await signUp('prev');
    const res = await call('GET', `/link-preview?url=${encodeURIComponent('http://127.0.0.1/')}`, {
      token,
    });
    expect(res.status).toBe(400);
  });

  it('rate-limits one user', async () => {
    const { token } = await signUp('prev');
    const url = `/link-preview?url=${encodeURIComponent('http://10.0.0.1/')}`;
    let last = 0;
    for (let i = 0; i < 31; i += 1) last = (await call('GET', url, { token })).status;
    expect(last).toBe(429);
  });
});

import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

export const MAX_HTML_BYTES = 1024 * 1024;
export const MAX_THUMB_BYTES = 100 * 1024;
const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 5000;

export type Preview = {
  url: string;
  title?: string;
  description?: string;
  siteName?: string;
  thumb?: string;
};

export class PreviewError extends Error {
  constructor(
    message: string,
    readonly blocked = false,
  ) {
    super(message);
  }
}

export type Deps = {
  fetch: (input: URL, init?: RequestInit) => Promise<Response>;
  /** Every address the name resolves to. */
  resolve: (host: string) => Promise<string[]>;
};

export const realDeps: Deps = {
  fetch: (input, init) => fetch(input, init),
  resolve: async (host) => (await lookup(host, { all: true })).map((entry) => entry.address),
};

function blockedV4(ip: string): boolean {
  const [a, b, c] = ip.split('.').map(Number) as [number, number, number];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

/** Private, loopback, link-local (cloud metadata is 169.254.169.254), CGNAT, multicast and reserved. */
export function isBlockedIp(ip: string): boolean {
  const kind = isIP(ip);
  if (kind === 4) return blockedV4(ip);
  if (kind !== 6) return true;
  const lower = ip.toLowerCase();
  // ::ffff:a.b.c.d and ::ffff:xxxx:xxxx wrap an IPv4 address.
  const mapped = lower.match(/^::ffff:(?:(\d+\.\d+\.\d+\.\d+)|([0-9a-f]{1,4}):([0-9a-f]{1,4}))$/);
  if (mapped) {
    if (mapped[1]) return blockedV4(mapped[1]);
    const hi = parseInt(mapped[2]!, 16);
    const lo = parseInt(mapped[3]!, 16);
    return blockedV4(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
  }
  return (
    lower === '::' ||
    lower === '::1' ||
    /^f[cd]/.test(lower) ||
    /^fe[89ab]/.test(lower) ||
    lower.startsWith('ff') ||
    lower.startsWith('64:ff9b:') ||
    lower.startsWith('2001:db8')
  );
}

/**
 * Checked after DNS resolution, so a public-looking name that points inside is refused too.
 *
 * ponytail: the request then resolves the name again, so a resolver that answers differently the
 * second time (DNS rebinding) could slip through. Pin the address with a custom dispatcher if that
 * becomes a real threat.
 */
async function assertPublic(url: URL, deps: Deps) {
  if (url.protocol !== 'http:' && url.protocol !== 'https:')
    throw new PreviewError('Only http and https links', true);
  if (url.port && url.port !== '80' && url.port !== '443')
    throw new PreviewError('That port is not allowed', true);
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(host) ? [host] : await deps.resolve(host).catch(() => []);
  if (!addresses.length) throw new PreviewError('That host does not resolve');
  if (addresses.some(isBlockedIp)) throw new PreviewError('That address is not allowed', true);
}

/** The body's bytes, or null once it passes `max` (the rest is not read). */
export async function readCapped(
  response: Pick<Response, 'body'>,
  max: number,
): Promise<Uint8Array | null> {
  const reader = response.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

/** Follows up to three redirects by hand so every hop is checked before it is requested. */
async function safeGet(
  start: string,
  deps: Deps,
  signal: AbortSignal,
  accept: string,
): Promise<{ response: Response; url: URL }> {
  let url: URL;
  try {
    url = new URL(start);
  } catch {
    throw new PreviewError('Not a link', true);
  }
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    await assertPublic(url, deps);
    const response = await deps.fetch(url, {
      redirect: 'manual',
      signal,
      headers: { accept, 'user-agent': 'FamicLinkPreview/1.0' },
    });
    const location = response.headers.get('location');
    if (response.status >= 300 && response.status < 400 && location) {
      await response.body?.cancel();
      url = new URL(location, url);
      continue;
    }
    if (!response.ok) throw new PreviewError(`The site answered ${response.status}`);
    return { response, url };
  }
  throw new PreviewError('Too many redirects');
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};
const decode = (text: string) =>
  text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&([a-z]+);/gi, (whole, name) => ENTITIES[name.toLowerCase()] ?? whole)
    .replace(/\s+/g, ' ')
    .trim();

const clip = (text: string | undefined, max: number) =>
  text ? decode(text).slice(0, max) || undefined : undefined;

/** Open Graph first, then Twitter cards, then the plain description and `<title>`. */
export function parseMeta(html: string, base: URL) {
  const meta = new Map<string, string>();
  for (const tag of html.match(/<meta\s[^>]*>/gi) ?? []) {
    const attr = (name: string) =>
      tag
        .match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i'))
        ?.slice(1)
        .find(Boolean);
    const key = (attr('property') ?? attr('name'))?.toLowerCase();
    const content = attr('content');
    if (key && content !== undefined && !meta.has(key)) meta.set(key, content);
  }
  const pick = (...keys: string[]) => keys.map((key) => meta.get(key)).find(Boolean);
  const title = pick('og:title', 'twitter:title') ?? html.match(/<title[^>]*>([^<]*)/i)?.[1];
  let image: string | undefined;
  try {
    const raw = pick('og:image', 'og:image:url', 'twitter:image');
    image = raw ? new URL(decode(raw), base).href : undefined;
  } catch {
    image = undefined;
  }
  return {
    title: clip(title, 300),
    description: clip(pick('og:description', 'twitter:description', 'description'), 600),
    siteName: clip(pick('og:site_name'), 100),
    image,
  };
}

async function fetchThumb(
  image: string,
  deps: Deps,
  signal: AbortSignal,
): Promise<string | undefined> {
  try {
    const { response } = await safeGet(image, deps, signal, 'image/*');
    const type = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? '';
    if (!/^image\/(jpeg|png|webp|gif)$/.test(type)) return undefined;
    const declared = Number(response.headers.get('content-length') ?? 0);
    if (declared > MAX_THUMB_BYTES) return undefined;
    const bytes = await readCapped(response, MAX_THUMB_BYTES);
    return bytes?.length
      ? `data:${type};base64,${Buffer.from(bytes).toString('base64')}`
      : undefined;
  } catch {
    return undefined;
  }
}

export async function fetchLinkPreview(link: string, deps: Deps = realDeps): Promise<Preview> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  const { response, url } = await safeGet(link, deps, signal, 'text/html,application/xhtml+xml');
  const bytes = await readCapped(response, MAX_HTML_BYTES);
  // Over the cap: the head is in the first megabyte anyway, so a truncated read is not an error.
  const html = new TextDecoder().decode(bytes ?? new Uint8Array());
  const { image, ...found } = parseMeta(html, url);
  const thumb = image ? await fetchThumb(image, deps, signal) : undefined;
  return { url: link, ...found, ...(thumb ? { thumb } : {}) };
}

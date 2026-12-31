import { decodeJoinCode, encodeJoinCode } from './join-link.util';

const PREFIX = 'famic-link:';

export type LinkCode = { id: string; publicKey: string; apiUrl?: string };

/**
 * The QR code's text: `famic-link:<request id>:<public key>[:<center>]`. The center is the API URL
 * as a join code (the `f` of `/join?f=`), the one the request was made on: a browser has no other
 * way to say which family center it is waiting on. Phones before it read the first two parts.
 */
export const encodeLinkCode = (id: string, publicKey: string, apiUrl?: string) =>
  `${PREFIX}${id}:${publicKey}${apiUrl ? `:${encodeJoinCode(apiUrl)}` : ''}`;

/** Null for any QR code that is not a Famic link code, or one whose center part is broken. */
export function parseLinkCode(text: string): LinkCode | null {
  if (!text.startsWith(PREFIX)) return null;
  const [id, publicKey, center] = text.slice(PREFIX.length).split(':');
  if (!id || !publicKey) return null;
  if (center === undefined) return { id, publicKey };
  const apiUrl = decodeJoinCode(center);
  return apiUrl ? { id, publicKey, apiUrl } : null;
}

/**
 * Same center, ignoring a trailing slash and the case of the host. An emulator reaches this Mac's
 * `localhost` as `10.0.2.2`, so the two count as one in development.
 */
export const sameCenter = (a: string, b: string) => {
  const norm = (url: string) => {
    try {
      const u = new URL(url);
      if (u.hostname === '10.0.2.2' || u.hostname === '127.0.0.1') u.hostname = 'localhost';
      return `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
    } catch {
      return url;
    }
  };
  return norm(a) === norm(b);
};

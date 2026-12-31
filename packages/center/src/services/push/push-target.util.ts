import type { PushRegistration } from '@famic/shared';

const IP_LITERAL = /^[\d.]+$|^\[/;

/**
 * The gateway as stored (origin plus path, no trailing slash), or null when the center must not
 * call it. The center fetches this address itself, so it takes only a public https host: no IP
 * literal, localhost, port or credentials.
 */
export function gatewayOf(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const host = url.hostname;
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return null;
  if (host === 'localhost' || host.endsWith('.localhost') || IP_LITERAL.test(host)) return null;
  if (!host.includes('.') || url.search || url.hash) return null;
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
}

/**
 * What `devices.push_token` holds: `<gateway>#<handle>`, so no migration was needed. A handle is
 * base64url and a stored gateway has no fragment, so the first `#` splits them.
 */
export function storedPushTarget(push: PushRegistration | null | undefined): string | null {
  const gateway = push ? gatewayOf(push.gateway) : null;
  return gateway && push?.handle ? `${gateway}#${push.handle}` : null;
}

/** The gateway and handle of a stored target. A raw FCM token from before the gateway is null. */
export function pushTargetOf(stored: string | null): PushRegistration | null {
  if (!stored?.startsWith('https://')) return null;
  const at = stored.indexOf('#');
  if (at < 0) return null;
  return { gateway: stored.slice(0, at), handle: stored.slice(at + 1) };
}

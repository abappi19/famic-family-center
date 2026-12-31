import type { AdminMeta } from '../admin-api.type';

/** The center protocol version this panel speaks. */
export const PANEL_PROTOCOL = 1;

const CENTER_PATH = '/functions/v1';

/**
 * The center API for what the owner pasted: a Supabase URL (`https://<ref>.supabase.co`,
 * `http://127.0.0.1:54321`) gets `/functions/v1`; an address that already has a path is
 * taken as the exact API URL. Null when it isn't a URL. Plain http only for localhost.
 */
export function deriveApiUrl(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) return null;
  const path = url.pathname.replace(/\/+$/, '');
  return `${url.origin}${path === '' ? CENTER_PATH : path}`;
}

/** Why a center can't be added, in words for the owner, or null when it can. */
export function checkMeta(meta: AdminMeta): string | null {
  if (meta.protocol.min > PANEL_PROTOCOL) return 'This center needs a newer version of the panel.';
  if (meta.protocol.max < PANEL_PROTOCOL) {
    return 'This center is too old for the panel. Update it with the command line.';
  }
  return null;
}

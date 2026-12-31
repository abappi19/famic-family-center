/** Where join links point. The app also accepts any other origin's `/join?f=`, so dev web works. */
export const JOIN_ORIGIN = 'https://famic.axonpack.dev';

// btoa and atob, not Buffer: this runs in React Native, the browser and Deno.
export function encodeJoinCode(apiUrl: string): string {
  const bytes = new TextEncoder().encode(apiUrl);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

/** The center API URL inside a join code, or null for garbage and anything that isn't http(s). */
export function decodeJoinCode(code: string): string | null {
  if (!/^[A-Za-z0-9_-]+$/.test(code)) return null;
  try {
    const padded = code.replaceAll('-', '+').replaceAll('_', '/');
    const binary = atob(padded + '='.repeat((4 - (padded.length % 4)) % 4));
    const url = new TextDecoder('utf-8', { fatal: true }).decode(
      Uint8Array.from(binary, (c) => c.charCodeAt(0)),
    );
    const { protocol } = new URL(url);
    return protocol === 'https:' || protocol === 'http:' ? url : null;
  } catch {
    return null;
  }
}

export function joinUrl(apiUrl: string, invite?: string): string {
  const url = `${JOIN_ORIGIN}/join?f=${encodeJoinCode(apiUrl)}`;
  return invite ? `${url}&i=${encodeURIComponent(invite)}` : url;
}

export function parseJoinUrl(link: string): { apiUrl: string; invite?: string } | null {
  try {
    const url = new URL(link.trim());
    if (url.pathname.replace(/\/+$/, '') !== '/join') return null;
    const code = url.searchParams.get('f');
    const apiUrl = code && decodeJoinCode(code);
    if (!apiUrl) return null;
    const invite = url.searchParams.get('i');
    return invite ? { apiUrl, invite } : { apiUrl };
  } catch {
    return null;
  }
}

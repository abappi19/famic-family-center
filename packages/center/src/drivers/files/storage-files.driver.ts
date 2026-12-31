import type { FilesDriver } from '../drivers.type';

export type StorageConfig = {
  /** Where this server reaches Storage (`SUPABASE_URL`). */
  url: string;
  /** The service key; nothing but the center can touch the bucket. */
  serviceKey: string;
  bucket: string;
  /** Where devices reach Storage, for signed download links; `url` when it is the same. */
  publicUrl?: string;
};

type Listed = { name: string; id: string | null; created_at: string };

const PAGE = 1000;

/** Supabase Storage over its REST API: one private bucket, read and written by the center only. */
export function storageFiles(config: StorageConfig, fetchFn: typeof fetch = fetch): FilesDriver {
  const headers = { authorization: `Bearer ${config.serviceKey}`, apikey: config.serviceKey };
  const api = (path: string) => `${config.url}/storage/v1${path}`;
  const object = (path: string) => `${config.bucket}/${path}`;

  return {
    async put(path, bytes) {
      const response = await fetchFn(api(`/object/${object(path)}`), {
        method: 'POST',
        headers: { ...headers, 'content-type': 'application/octet-stream', 'x-upsert': 'true' },
        body: bytes,
      });
      if (!response.ok) throw new Error(`Storage answered ${response.status}`);
    },
    async get(path) {
      const response = await fetchFn(api(`/object/authenticated/${object(path)}`), { headers });
      return response.ok ? new Uint8Array(await response.arrayBuffer()) : null;
    },
    async delete(path) {
      await fetchFn(api(`/object/${config.bucket}`), {
        method: 'DELETE',
        headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify({ prefixes: [path] }),
      });
    },
    async olderThan(before) {
      const old: string[] = [];
      for (let offset = 0; ; offset += PAGE) {
        const response = await fetchFn(api(`/object/list/${config.bucket}`), {
          method: 'POST',
          headers: { ...headers, 'content-type': 'application/json' },
          body: JSON.stringify({ prefix: '', limit: PAGE, offset }),
        });
        if (!response.ok) return old;
        const page = (await response.json()) as Listed[];
        // Folders (`avatars/`) come back with no id.
        for (const item of page)
          if (item.id && Date.parse(item.created_at) < before) old.push(item.name);
        if (page.length < PAGE) return old;
      }
    },
    async ready() {
      const response = await fetchFn(api(`/bucket/${config.bucket}`), { headers }).catch(
        () => null,
      );
      if (response?.ok) return true;
      // Storage answers a missing bucket (uploads off at deploy) with 400 NoSuchBucket.
      return response?.status === 400 || response?.status === 404 ? null : false;
    },
    async signedUrl(path, seconds) {
      const response = await fetchFn(api(`/object/sign/${object(path)}`), {
        method: 'POST',
        headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify({ expiresIn: seconds }),
      });
      if (!response.ok) return null;
      const { signedURL } = (await response.json()) as { signedURL: string };
      return `${config.publicUrl ?? config.url}/storage/v1${signedURL}`;
    },
  };
}

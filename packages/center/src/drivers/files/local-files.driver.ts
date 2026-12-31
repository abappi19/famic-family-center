import { openAsBlob } from 'node:fs';
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { env } from '../../config/env.service';
import type { FilesDriver } from '../drivers.type';

const root = () => env.attachmentsDir ?? join(process.cwd(), 'data/attachments');

/** Files on the server's disk, under `ATTACHMENTS_DIR`. Callers pass only validated names. */
export const localFiles: FilesDriver = {
  async put(path, bytes) {
    const file = join(root(), path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, bytes);
  },
  async get(path) {
    const bytes = await readFile(join(root(), path)).catch(() => null);
    return bytes && new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.length);
  },
  async open(path) {
    const file = join(root(), path);
    // Bun's `openAsBlob` doesn't throw for a missing file, so check first.
    return (await stat(file).catch(() => null)) ? openAsBlob(file) : null;
  },
  async delete(path) {
    await rm(join(root(), path), { force: true });
  },
  async olderThan(before) {
    const old: string[] = [];
    for (const entry of await readdir(root(), { withFileTypes: true }).catch(() => [])) {
      if (!entry.isFile()) continue;
      const { mtimeMs } = await stat(join(root(), entry.name));
      if (mtimeMs < before) old.push(entry.name);
    }
    return old;
  },
};

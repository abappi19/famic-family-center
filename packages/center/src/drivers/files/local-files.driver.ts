import { createWriteStream, openAsBlob } from 'node:fs';
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import type { ReadableStream as WebStream } from 'node:stream/web';
import { pipeline } from 'node:stream/promises';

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
  async putStream(path, body, max) {
    const file = join(root(), path);
    await mkdir(dirname(file), { recursive: true });
    let size = 0;
    const count = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        size += chunk.length;
        done(size > max ? new RangeError('past the cap') : null, chunk);
      },
    });
    try {
      await pipeline(Readable.fromWeb(body as WebStream), count, createWriteStream(file));
      return size;
    } catch (error) {
      await rm(file, { force: true });
      if (error instanceof RangeError) return null;
      throw error;
    }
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

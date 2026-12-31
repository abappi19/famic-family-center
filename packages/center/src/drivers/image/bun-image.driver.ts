import type { ImageDriver } from '../drivers.type';

/** A square photo shown at most 72pt: 512px covers a 3x screen, and WebP keeps it near 30 KB. */
const SIZE = 512;

/**
 * Bun's own image pipeline (libjpeg-turbo, libspng, libwebp), so the server needs no native module.
 * Decoding stops at 40 MP before any pixels are allocated, so a tiny file claiming a huge canvas is
 * cheap to refuse.
 */
export const bunImage: ImageDriver = {
  reencodeAvatar: (bytes) =>
    new Bun.Image(bytes, { maxPixels: 40_000_000 })
      .resize(SIZE, SIZE, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 80 })
      .bytes(),
};

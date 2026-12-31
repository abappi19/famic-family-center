import type { ImageDriver } from '../drivers.type';

/** The app already sends a small square; without an image library a bigger one is refused. */
export const MAX_PASSTHROUGH_AVATAR_BYTES = 200 * 1024;

/** For runtimes with no image library (the edge): stores the photo as sent, if it is small. */
export const passthroughImage: ImageDriver = {
  reencodeAvatar: async (bytes) => {
    if (bytes.length > MAX_PASSTHROUGH_AVATAR_BYTES)
      throw new Error('Photo too big to store as is');
    return bytes;
  },
};

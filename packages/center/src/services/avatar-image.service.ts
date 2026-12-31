import { drivers } from '../drivers';

/** The runtime's image driver: a 512px WebP under Bun, the photo as sent where there is no library. */
export const reencodeAvatar = (bytes: Uint8Array): Promise<Uint8Array> =>
  drivers().image.reencodeAvatar(bytes);

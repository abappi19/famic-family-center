import type { AdminMeta } from '../admin-api.type';
import type { CenterDescriptor } from '../descriptor.type';

import type { CenterAdminApi } from './admin-client.util';
import { HttpError } from './http.util';

export type Connection = { apiUrl: string; descriptor: CenterDescriptor; meta: AdminMeta };

/**
 * Confirms that an address is a famic center before anything is saved: the descriptor says it is
 * one, `meta` says whether it is set up and speaks the admin API.
 */
export async function connectCenter(api: CenterAdminApi, apiUrl: string): Promise<Connection> {
  const ref = { apiUrl, token: null };
  let descriptor: CenterDescriptor;
  try {
    descriptor = await api.descriptor(ref);
  } catch (error) {
    throw error instanceof HttpError
      ? new Error('That address does not look like a famic center.')
      : new Error('Could not reach that address. Check the URL and that the center is running.');
  }
  if (descriptor.famic !== 1) throw new Error('That address does not look like a famic center.');

  try {
    return { apiUrl, descriptor, meta: await api.meta(ref) };
  } catch (error) {
    throw error instanceof HttpError && [404, 501].includes(error.status)
      ? new Error('This center does not answer the admin API yet. Update it, then try again.')
      : error;
  }
}

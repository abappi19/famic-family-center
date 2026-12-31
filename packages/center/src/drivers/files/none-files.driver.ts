import type { FilesDriver } from '../drivers.type';
import { status } from '../../utils/http-error.util';

/** A center with attachments off: nothing is stored, and an upload is refused. */
export const noFiles: FilesDriver = {
  put: async () => {
    throw status(403, { error: 'Attachments are off on this center' });
  },
  get: async () => null,
  delete: async () => {},
  olderThan: async () => [],
};

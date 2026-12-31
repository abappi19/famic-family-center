import { FAMIC_CENTER_PATH } from '@famic/center/consts/center.const';
import { centerDescriptor } from '@famic/center/services/descriptor.service';
import { status } from '@famic/center/utils/http-error.util';

import { route } from '../_shared/handler';
import { endpoints } from '../_shared/runtime';

/** The signed descriptor, at `<api>/famic-center` (D22): a function name can't start with a dot. */
export const routes = [
  route({
    method: 'GET',
    path: FAMIC_CENTER_PATH,
    handle: async ({ set }) => {
      const descriptor = await centerDescriptor(endpoints);
      if (!descriptor) throw status(404, { error: 'This center has no key yet' });
      set.headers['cache-control'] = 'public, max-age=300';
      return descriptor;
    },
  }),
];

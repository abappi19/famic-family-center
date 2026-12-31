import { Elysia, status } from 'elysia';

import { DESCRIPTOR_PATH, FAMIC_CENTER_PATH } from '../../consts/center.const';
import { centerDescriptor, type CenterEndpoints } from '../../services/descriptor.service';

/** Who this center is and where to reach it, signed with the center key. Public, at both paths. */
export const descriptorRoute = (endpoints: CenterEndpoints) => {
  const handler = async ({ set }: { set: { headers: Record<string, string | number> } }) => {
    const descriptor = await centerDescriptor(endpoints);
    if (!descriptor) throw status(404, { error: 'This center has no key yet' });
    set.headers['cache-control'] = 'public, max-age=300';
    return descriptor;
  };
  return new Elysia().get(DESCRIPTOR_PATH, handler).get(FAMIC_CENTER_PATH, handler);
};

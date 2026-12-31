import { SHARING_CATEGORIES } from '@famic/center/db/schema/sharing.schema';
import {
  birthdateBody,
  policiesQuery,
  setPolicyBody,
  sharerQuery,
} from '@famic/center/schemas/sharing.schema';
import { setBirthdate } from '@famic/center/services/birthdate.service';
import { accessFor, listPolicies, setPolicy } from '@famic/center/services/sharing-policy.service';

import { route } from '../_shared/handler';

export const routes = [
  // Your own settings, or with `sharerId` a child's, for their parents.
  route({
    method: 'GET',
    path: '/sharing/policies',
    auth: true,
    query: policiesQuery,
    handle: ({ auth, query }) => listPolicies(auth.user.id, query.sharerId ?? auth.user.id),
  }),
  route({
    method: 'PUT',
    path: '/sharing/policies',
    auth: true,
    body: setPolicyBody,
    handle: async ({ auth, body: { sharerId, ...input } }) => {
      await setPolicy(auth.user.id, sharerId ?? auth.user.id, input);
      return { ok: true };
    },
  }),
  // How `sharerId` answers my request for each category, so the asker knows what to expect.
  route({
    method: 'GET',
    path: '/sharing/access',
    auth: true,
    query: sharerQuery,
    handle: async ({ auth, query }) => ({
      access: Object.fromEntries(
        await Promise.all(
          SHARING_CATEGORIES.map(
            async (category) =>
              [category, await accessFor(auth.user.id, query.sharerId, category)] as const,
          ),
        ),
      ),
    }),
  }),
  route({
    method: 'PUT',
    path: '/sharing/birthdate',
    auth: true,
    body: birthdateBody,
    handle: async ({ auth, body }) => {
      await setBirthdate(auth.user.id, body.userId ?? auth.user.id, body.birthdate);
      return { ok: true };
    },
  }),
];

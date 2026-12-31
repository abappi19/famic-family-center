/**
 * Every route in one function. The app calls `<supabase url>/functions/v1/api/<path>`, so one
 * instance warms up once and then serves every path. `famic-center` and `invites` also stay as
 * their own functions, for what a join link reaches at `/functions/v1` before the app knows the
 * `api` address.
 */
import { announceFamilyChange } from '@famic/center/services/family-events.service';

import { routePath } from '../_shared/handler';
import { endpoints, serve } from '../_shared/runtime';
import { withAdminCors } from '../admin/cors';
import { adminRoutes } from '../admin/routes';
import { routes as attachments } from '../attachments/routes';
import { routes as auth } from '../auth/routes';
import { routes as calls } from '../calls/routes';
import { routes as devices } from '../devices/routes';
import { routes as envelopes } from '../envelopes/routes';
import { routes as famicCenter } from '../famic-center/routes';
import { routes as families } from '../families/routes';
import { routes as gifs } from '../gifs/routes';
import { routes as health } from '../health/routes';
import { routes as internal } from '../internal/routes';
import { routes as invites } from '../invites/routes';
import { routes as linkPreview } from '../link-preview/routes';
import { routes as linkRequests } from '../link-requests/routes';
import { routes as me } from '../me/routes';
import { routes as sharing } from '../sharing/routes';
import { routes as users } from '../users/routes';
import { routes as v1 } from '../v1/routes';

export const routes = [
  ...adminRoutes(endpoints),
  ...attachments,
  ...auth,
  ...calls,
  ...devices,
  ...envelopes,
  ...famicCenter,
  ...families,
  ...gifs,
  ...health,
  ...internal,
  ...invites,
  ...linkPreview,
  ...linkRequests,
  ...me,
  ...sharing,
  ...users,
  ...v1,
];

serve(routes, {
  // Returns at once for anything but a write under `/families/:id`.
  after: announceFamilyChange,
  // The admin panel's CORS, for admin paths only.
  wrap: (handler) => {
    const admin = withAdminCors(handler);
    return (request, info) =>
      routePath(new URL(request.url)).startsWith('/admin/')
        ? admin(request, info)
        : handler(request, info);
  },
});

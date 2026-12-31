import { Elysia } from 'elysia';

import { adminMeta } from '../../../../services/admin/center-status.service';

/** Public: the panel reads it before anyone signs in, to add the center and to hide what it can't do. */
export const metaRoute = new Elysia().get('/meta', () => adminMeta());

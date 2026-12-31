import { Elysia } from 'elysia';

import { adminHealth } from '../../../../services/admin/center-status.service';

export const healthRoute = new Elysia().get('/health', () => adminHealth());

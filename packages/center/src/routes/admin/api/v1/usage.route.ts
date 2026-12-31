import { Elysia } from 'elysia';

import { adminUsage } from '../../../../services/admin/center-status.service';

export const usageRoute = new Elysia().get('/usage', () => adminUsage());

import { Elysia } from 'elysia';

import { listAudit } from '../../../../services/admin/audit.service';

export const auditRoute = new Elysia().get('/audit', () => listAudit());

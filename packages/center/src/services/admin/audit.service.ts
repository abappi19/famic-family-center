import type { AdminAuditResponse } from '@famic/shared';
import { desc } from 'drizzle-orm';

import { db } from '../../db/client';
import { adminAudit } from '../../db/schema';

export async function audit(action: string, detail: string | null = null) {
  await db.insert(adminAudit).values({ action, detail });
}

export async function listAudit(limit = 200): Promise<AdminAuditResponse> {
  const rows = await db.select().from(adminAudit).orderBy(desc(adminAudit.at)).limit(limit);
  return {
    entries: rows.map(({ id, at, action, detail }) => ({ id, at: at.getTime(), action, detail })),
  };
}

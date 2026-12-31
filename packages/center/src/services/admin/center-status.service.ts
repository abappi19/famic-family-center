import type { AdminHealth, AdminMeta, AdminUsage } from '@famic/shared';
import { count, eq, max, sql } from 'drizzle-orm';

import { CENTER_VERSION, PROTOCOL } from '../../consts/center.const';
import { db } from '../../db/client';
import { adminAudit, centerOperator, devices, users } from '../../db/schema';
import { drivers } from '../../drivers';
import { noFiles } from '../../drivers/files/none-files.driver';
import { capabilitiesOf } from '../center-capabilities.service';
import { loadSettings } from '../center-settings.service';
import { isClaimed } from './operator.service';

const succeeds = (query: Promise<unknown>) =>
  query.then(
    () => true,
    () => false,
  );

export async function adminMeta(): Promise<AdminMeta> {
  const settings = await loadSettings();
  return {
    centerId: drivers().keys.center()?.centerId ?? '',
    name: settings.name,
    version: CENTER_VERSION,
    protocol: { ...PROTOCOL },
    capabilities: capabilitiesOf(settings),
    claimed: await isClaimed(),
  };
}

/** ponytail: registry and clock skew are null (not checked) until something reports them. */
export async function adminHealth(): Promise<AdminHealth> {
  const settings = await loadSettings();
  const database = await succeeds(db.execute(sql`select 1`));
  // Drizzle's own table, or the Supabase CLI's (a Supabase deploy pushes the migrations through it).
  const migrated =
    (await succeeds(db.execute(sql`select 1 from drizzle.__drizzle_migrations limit 1`))) ||
    (await succeeds(db.execute(sql`select 1 from supabase_migrations.schema_migrations limit 1`)));
  const [operator] = database ? await db.select().from(centerOperator).limit(1) : [];
  // Each retention pass leaves an audit row (`runRetention`).
  const [retention] = database
    ? await db
        .select({ at: max(adminAudit.at) })
        .from(adminAudit)
        .where(eq(adminAudit.action, 'retention'))
    : [];
  const { files } = drivers();
  const warnings: string[] = [];
  if (!drivers().keys.center()) warnings.push('This center has no key (FAMIC_CENTER_KEY)');
  if (settings.pushGateway && !operator?.registeredAt)
    warnings.push('Push is on but the center is not registered with the gateway');
  return {
    database,
    migrated,
    realtime: drivers().keys.realtime() ? true : null,
    storage: files === noFiles ? null : files.ready ? await files.ready() : true,
    pushGateway: settings.pushGateway ? Boolean(operator?.registeredAt) : null,
    registryMatches: null,
    clockSkewMs: null,
    cronLastRunAt: retention?.at ? new Date(retention.at).getTime() : null,
    warnings,
  };
}

/** ponytail: pushes aren't counted yet, so they read 0; limits are null because the center can't see its plan. */
export async function adminUsage(): Promise<AdminUsage> {
  const result = await db.execute<{ bytes: string }>(
    sql`select pg_database_size(current_database())::text as bytes`,
  );
  // postgres-js returns the rows; PGlite (tests) returns `{ rows }`.
  const [size] = (result as unknown as { rows?: { bytes: string }[] }).rows ?? result;
  const [members] = await db.select({ n: count() }).from(users);
  const [deviceCount] = await db.select({ n: count() }).from(devices);
  return {
    databaseBytes: Number(size?.bytes ?? 0),
    databaseLimitBytes: null,
    storageBytes: null,
    storageLimitBytes: null,
    egressEstimateBytes: null,
    pushesToday: 0,
    pushesThisMonth: 0,
    members: members?.n ?? 0,
    devices: deviceCount?.n ?? 0,
  };
}

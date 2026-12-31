import { lt } from 'drizzle-orm';

import { db } from '../db/client';
import { envelopes, syncAppliedOps } from '../db/schema';
import { audit } from './admin/audit.service';
import { purgeExpiredAttachments } from './attachment.service';
import {
  DEFAULT_RETENTION_DAYS,
  MAX_RETENTION_DAYS,
  MIN_RETENTION_DAYS,
} from '../consts/retention.const';
import { loadSettings } from './center-settings.service';

const DAY_MS = 24 * 60 * 60 * 1000;
export const ENVELOPE_TTL_MS = DEFAULT_RETENTION_DAYS * DAY_MS;

/** How long an undelivered envelope waits, from the owner's setting. */
export async function envelopeTtlMs() {
  const days = (await loadSettings()).retentionDays ?? DEFAULT_RETENTION_DAYS;
  return Math.min(Math.max(days, MIN_RETENTION_DAYS), MAX_RETENTION_DAYS) * DAY_MS;
}

/** Envelopes a device never collected. Collected ones are already gone, deleted on acknowledge. */
export async function purgeExpiredEnvelopes(now = Date.now()): Promise<number> {
  const deleted = await db
    .delete(envelopes)
    .where(lt(envelopes.createdAt, new Date(now - (await envelopeTtlMs()))))
    .returning({ id: envelopes.id });
  return deleted.length;
}

export const APPLIED_OP_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/** Pushed op ids, kept only long enough to spot a batch sent twice. */
export async function purgeOldAppliedOps(now = Date.now()): Promise<number> {
  const deleted = await db
    .delete(syncAppliedOps)
    .where(lt(syncAppliedOps.appliedAt, new Date(now - APPLIED_OP_TTL_MS)))
    .returning({ opId: syncAppliedOps.opId });
  return deleted.length;
}

/** One retention pass. Reported, never thrown: a failed sweep is a spool bigger than it should be. */
export async function runRetention() {
  try {
    const purged = await purgeExpiredEnvelopes();
    if (purged) console.log(`Purged ${purged} expired envelopes`);
    const files = await purgeExpiredAttachments();
    if (files) console.log(`Purged ${files} expired attachments`);
    await purgeOldAppliedOps();
    // The admin panel's health reads the last run from here.
    await audit('retention', `${purged} envelopes, ${files} attachments`);
    return { ok: true, envelopes: purged, attachments: files };
  } catch (error) {
    // The code only: a database error's message carries the query's parameters.
    console.error('Retention pass failed', (error as { code?: string }).code ?? 'unknown');
    return { ok: false, envelopes: 0, attachments: 0 };
  }
}

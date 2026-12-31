import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { db } from '../db/client';
import { sharingPolicies } from '../db/schema';
import { accessFor } from '../services/sharing-policy.service';
import { sharingFamily } from './sharing.fixture';

const migration = readFileSync(
  fileURLToPath(new URL('../../drizzle/migrations/0029_merge_app_usage.sql', import.meta.url)),
  'utf8',
);
const runMigration = async () => {
  for (const statement of migration.split('--> statement-breakpoint')) {
    await db.execute(sql.raw(statement));
  }
};

describe('merging time per app into App usage', () => {
  it('keeps the more restrictive of the two old answers, defaults included', async () => {
    const { a, b, c, d } = await sharingFamily();
    const row = (sharer: string, viewer: string, category: string, access: string) => ({
      sharerId: sharer,
      viewerId: viewer,
      category: category as 'appUsage',
      access: access as 'auto',
      updatedBy: sharer,
    });
    await db.insert(sharingPolicies).values([
      // b's spouse a: totals by default auto, per app turned off → off.
      row(b.user.id, a.user.id, 'appDetail', 'off'),
      // d for b: totals ask first, per app on → ask first.
      row(d.user.id, b.user.id, 'appUsage', 'approval'),
      row(d.user.id, b.user.id, 'appDetail', 'auto'),
      // a for spouse b: per app on, totals by default auto → auto, the default: no row left.
      row(a.user.id, b.user.id, 'appDetail', 'auto'),
    ]);
    await runMigration();

    expect(await accessFor(a.user.id, b.user.id, 'appUsage')).toBe('off');
    expect(await accessFor(a.user.id, b.user.id, 'appDetail')).toBe('off');
    expect(await accessFor(b.user.id, d.user.id, 'appUsage')).toBe('approval');
    expect(await accessFor(b.user.id, a.user.id, 'appUsage')).toBe('auto');
    expect(await accessFor(a.user.id, c.user.id, 'appUsage')).toBe('auto');
    const left = await db.select().from(sharingPolicies);
    expect(left.some((p) => p.category === 'appDetail')).toBe(false);
    expect(left.some((p) => p.sharerId === a.user.id && p.viewerId === b.user.id)).toBe(false);
  });
});

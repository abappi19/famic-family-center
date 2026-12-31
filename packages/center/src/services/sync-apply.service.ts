import { and, eq } from 'drizzle-orm';

import { db } from '../db/client';
import { type FamilyRole, type SyncEntity, syncAppliedOps, syncTombstones } from '../db/schema';
import { expenseHandlers } from './sync-apply-expenses.service';
import { todoHandlers } from './sync-apply-todos.service';
import { HttpError, status } from '../utils/http-error.util';

export type Actor = { familyId: string; userId: string; role: FamilyRole };
export type Fields = Record<string, unknown>;

/** How one entity's ops map onto its existing services, permission checks included. */
export type Handler = {
  exists: (familyId: string, id: string) => Promise<boolean>;
  create: (actor: Actor, id: string, fields: Fields) => Promise<unknown>;
  update: (actor: Actor, id: string, fields: Fields) => Promise<unknown>;
  delete: (actor: Actor, id: string) => Promise<unknown>;
};

export type Op = {
  id: string;
  entity: SyncEntity;
  action: 'upsert' | 'delete' | 'restore';
  rowId: string;
  fields?: Fields;
};

export type OpResult = {
  id: string;
  status: 'applied' | 'duplicate' | 'gone' | 'rejected';
  error?: string;
};

const HANDLERS: Record<SyncEntity, Handler> = { ...expenseHandlers, ...todoHandlers };

/**
 * Applies a device's queued changes in order, each through the same service and checks as its REST
 * route. An update carries only the fields the person changed and is merged onto the row as it is
 * now, so two people editing different fields both keep theirs, and for the same field the later
 * push wins. A row that was deleted stays deleted (`gone`). A refusal is reported and the rest
 * still go: the device then pulls from scratch to put its copy back to the server's.
 *
 * `restore` (a row from a backup) creates the row only if the server has never seen it.
 */
export async function applyOps(actor: Actor, ops: Op[]): Promise<OpResult[]> {
  const results: OpResult[] = [];
  for (const op of ops) results.push({ id: op.id, ...(await applyOp(actor, op)) });
  return results;
}

async function applyOp(actor: Actor, op: Op): Promise<Omit<OpResult, 'id'>> {
  const [seen] = await db
    .select()
    .from(syncAppliedOps)
    .where(and(eq(syncAppliedOps.userId, actor.userId), eq(syncAppliedOps.opId, op.id)));
  if (seen) return { status: 'duplicate' };

  const [deleted] = await db
    .select()
    .from(syncTombstones)
    .where(
      and(
        eq(syncTombstones.familyId, actor.familyId),
        eq(syncTombstones.entity, op.entity),
        eq(syncTombstones.rowId, op.rowId),
      ),
    );
  if (deleted) return { status: 'gone' };

  const handler = HANDLERS[op.entity];
  const fields = op.fields ?? {};
  try {
    const exists = await handler.exists(actor.familyId, op.rowId);
    if (op.action === 'delete') {
      if (exists) await handler.delete(actor, op.rowId);
    } else if (!exists) await handler.create(actor, op.rowId, fields);
    else if (op.action === 'upsert') await handler.update(actor, op.rowId, fields);
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    return { status: 'rejected', error: (error.body as { error?: string })?.error };
  }
  // ponytail: recorded after the change rather than in its transaction; a crash in between replays
  // one op, which carries absolute values anyway.
  await db
    .insert(syncAppliedOps)
    .values({ userId: actor.userId, opId: op.id })
    .onConflictDoNothing();
  return { status: 'applied' };
}

/** A create needs the fields its service requires; a missing one is a refusal, not a crash. */
export function requireFields(fields: Fields, names: string[]) {
  const missing = names.filter((name) => fields[name] === undefined);
  if (missing.length) throw status(400, { error: `Missing ${missing.join(', ')}` });
}

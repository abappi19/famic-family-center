import { t, uuidList } from '../utils/schema.util';

/** `?userIds=a,b`, at most 50. */
export const lastSeenQuery = t.Object({ userIds: uuidList(50) });

export const presenceBody = t.Object({ state: t.Union([t.Literal('away'), t.Literal('hidden')]) });

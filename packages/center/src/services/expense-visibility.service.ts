import { canView } from './sharing-policy.service';
import { activeMemberIds } from './family-access.service';

export type Visibility = { viewerId: string; sharerIds: string[] };

/**
 * Whose paid expenses this viewer may see, worked out once per request: the viewer and every
 * member who shares 'expenses' with them. An expense paid by anyone else is still visible when the
 * viewer has a share in it (see `where` in expense.service).
 */
export async function expenseVisibility(familyId: string, viewerId: string): Promise<Visibility> {
  const members = await activeMemberIds(familyId);
  const allowed = await Promise.all(members.map((id) => canView(viewerId, id, 'expenses')));
  return { viewerId, sharerIds: members.filter((_, i) => allowed[i]) };
}

import { loadSettings } from './center-settings.service';
import { memberCount } from './family.service';
import { status } from '../utils/http-error.util';

/**
 * 403 `family-full` when the family already has the center's `maxMembers` active members. Pending
 * members don't count. A center whose owner never set it has the default of 50. 403, so the invite lockouts
 * don't count it.
 */
export async function assertFamilyHasRoom(familyId: string) {
  const { maxMembers } = await loadSettings();
  if ((await memberCount(familyId)) < maxMembers) return;
  throw status(403, { error: 'This family is full.', code: 'family-full' });
}

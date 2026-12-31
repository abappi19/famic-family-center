import type { RelationshipKind, SharingAccess, SharingCategory } from '../db/schema';

export type AgeBand = 'under13' | 'teen' | 'adult';

export function ageBand(birthdate: string, now = new Date()): AgeBand {
  const [y, m, d] = birthdate.split('-').map(Number) as [number, number, number];
  let age = now.getUTCFullYear() - y;
  if (now.getUTCMonth() + 1 < m || (now.getUTCMonth() + 1 === m && now.getUTCDate() < d)) age -= 1;
  if (age < 13) return 'under13';
  return age < 18 ? 'teen' : 'adult';
}

// Status and screen time auto-answer a parent; media and app usage (which lists each app) stay off.
const TEEN_DEFAULTS: SharingCategory[] = ['presence', 'device', 'screenTime'];

/**
 * How one viewer's request for one category is answered before anybody changes anything. `relation`
 * is what the viewer is to the sharer. `locked` rows can't be changed by anyone (battery and last
 * seen always auto-answer a spouse and parents). An under-13 child auto-answers a parent by default
 * and can't change it themselves (see `mayEdit`), but the parent still manages those rows.
 */
export function defaultRule(
  relation: RelationshipKind | null,
  band: AgeBand,
  category: SharingCategory,
): { access: SharingAccess; locked: boolean } {
  const close = relation === 'spouse' || relation === 'parent';
  if (close && category === 'presence') return { access: 'auto', locked: true };
  // Steps need a permission on the member's phone, asked when they turn it on: never on by default.
  if (category === 'activity') return { access: 'off', locked: false };
  if (relation === 'spouse') return { access: 'auto', locked: false };
  if (relation === 'parent' && band === 'under13') return { access: 'auto', locked: false };
  if (relation === 'parent' && band === 'teen') {
    return { access: TEEN_DEFAULTS.includes(category) ? 'auto' : 'off', locked: false };
  }
  return { access: 'off', locked: false };
}

/** A child under 13 can't change their own sharing; their parents can. Everyone else decides for themselves. */
export function mayEdit(editor: 'self' | 'parent', band: AgeBand): boolean {
  return editor === 'self' ? band !== 'under13' : band === 'under13';
}

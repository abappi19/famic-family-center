/** Read as "a member is the `kind` of another". */
export type RelationshipKind = 'spouse' | 'parent' | 'child' | 'sibling' | 'other';

export const INVERSE_KIND: Record<RelationshipKind, RelationshipKind> = {
  spouse: 'spouse',
  parent: 'child',
  child: 'parent',
  sibling: 'sibling',
  other: 'other',
};

/** The plain name of each kind, used when nobody picked a word for it. */
export const NEUTRAL_LABEL: Record<RelationshipKind, string> = {
  spouse: 'Spouse',
  parent: 'Parent',
  child: 'Child',
  sibling: 'Sibling',
  other: 'Family',
};

/** What the person asked can call the proposer, by the word the proposer used for them. */
const RECIPROCALS: Record<string, string[]> = {
  Wife: ['Husband'],
  Husband: ['Wife'],
  Partner: ['Partner'],
  Mom: ['Son', 'Daughter'],
  Dad: ['Son', 'Daughter'],
  Son: ['Mom', 'Dad'],
  Daughter: ['Mom', 'Dad'],
  Brother: ['Brother', 'Sister'],
  Sister: ['Brother', 'Sister'],
  Grandma: ['Grandson', 'Granddaughter'],
  Grandpa: ['Grandson', 'Granddaughter'],
  Grandson: ['Grandma', 'Grandpa'],
  Granddaughter: ['Grandma', 'Grandpa'],
};

/**
 * A proposer set someone as `label` (of `kind`); these are the words that person can pick for the
 * proposer when accepting, with the plain one last so nobody is forced into a word that's wrong
 * for them. "Wife" gives Husband or Spouse; "Daughter" gives Mom, Dad or Parent.
 */
export function reciprocalChoices(label: string | null, kind: RelationshipKind): string[] {
  const neutral = NEUTRAL_LABEL[INVERSE_KIND[kind]];
  return [...(RECIPROCALS[label ?? ''] ?? []).filter((c) => c !== neutral), neutral];
}

/**
 * The word for the proposer when the person accepting didn't pick one (an older app): only a pair
 * the proposer's word decides (Wife and Husband), else none, which reads as the plain kind.
 */
export function defaultReciprocal(label: string | null, kind: RelationshipKind): string | null {
  const choices = reciprocalChoices(label, kind);
  return choices.length === 2 ? choices[0]! : null;
}

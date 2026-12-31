import { expect, it } from 'vitest';

import { defaultReciprocal, reciprocalChoices } from '../relationship.util';

it('offers the matching words for the proposer, plain one last', () => {
  expect(reciprocalChoices('Wife', 'spouse')).toEqual(['Husband', 'Spouse']);
  expect(reciprocalChoices('Partner', 'spouse')).toEqual(['Partner', 'Spouse']);
  expect(reciprocalChoices('Daughter', 'child')).toEqual(['Mom', 'Dad', 'Parent']);
  expect(reciprocalChoices('Dad', 'parent')).toEqual(['Son', 'Daughter', 'Child']);
  expect(reciprocalChoices('Sister', 'sibling')).toEqual(['Brother', 'Sister', 'Sibling']);
  expect(reciprocalChoices('Grandma', 'other')).toEqual(['Grandson', 'Granddaughter', 'Family']);
  expect(reciprocalChoices(null, 'parent')).toEqual(['Child']);
  expect(reciprocalChoices('Other family', 'other')).toEqual(['Family']);
});

it('fills in only a word the proposer’s word decides', () => {
  expect(defaultReciprocal('Wife', 'spouse')).toBe('Husband');
  expect(defaultReciprocal('Husband', 'spouse')).toBe('Wife');
  expect(defaultReciprocal('Daughter', 'child')).toBeNull();
  expect(defaultReciprocal(null, 'spouse')).toBeNull();
});

import { describe, expect, it } from 'vitest';

import { mayApplyListChange } from '../list-rules.util';

const member = { userId: 'u2', role: 'member' } as const;
const admin = { userId: 'u3', role: 'admin' } as const;
const child = { userId: 'u4', role: 'child' } as const;
const mine = { createdBy: 'u1' };
const pay = (fromUser: string) =>
  ({
    entity: 'settlement',
    action: 'upsert',
    fields: { createdBy: 'u2', fromUser, toUser: 'u1' },
  }) as const;

describe('mayApplyListChange', () => {
  it('lets any member change todos and lists', () => {
    expect(mayApplyListChange(child, { entity: 'todo', action: 'upsert', fields: {} }, null)).toBe(
      true,
    );
  });

  it('lets only who recorded an expense, or an admin, change it, and never a child', () => {
    const edit = { entity: 'expense', action: 'upsert', fields: { createdBy: 'u2' } } as const;
    expect(mayApplyListChange(member, edit, mine)).toBe(false);
    expect(mayApplyListChange(admin, edit, mine)).toBe(true);
    expect(mayApplyListChange(member, edit, null)).toBe(true);
    expect(mayApplyListChange({ ...child, userId: 'u2' }, edit, null)).toBe(false);
  });

  it('records a payment only for its payer or payee, and never edits one', () => {
    expect(mayApplyListChange(member, pay('u2'), null)).toBe(true);
    expect(mayApplyListChange(member, pay('u5'), null)).toBe(false);
    expect(mayApplyListChange(member, pay('u2'), { createdBy: 'u2' })).toBe(false);
  });

  it('refuses unknown entities and wallet deletes', () => {
    expect(
      mayApplyListChange(admin, { entity: 'budget', action: 'upsert', fields: {} }, null),
    ).toBe(false);
    expect(mayApplyListChange(admin, { entity: 'wallet', action: 'delete', fields: {} }, {})).toBe(
      false,
    );
  });
});

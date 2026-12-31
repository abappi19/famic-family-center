import { call } from './api.fixture';
import { makeFamily } from './family.fixture';

export const yearsAgo = (years: number) => {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() - years);
  return d.toISOString().slice(0, 10);
};

export const setBirthdate = (token: string, birthdate: string, userId?: string) =>
  call('PUT', '/sharing/birthdate', { token, body: { birthdate, userId } });

export const policy = (token: string, body: Record<string, unknown>) =>
  call('PUT', '/sharing/policies', { token, body });

/**
 * a: admin, b: a's spouse, c: their child, d: a fourth member with no links. Links are proposed by
 * a and accepted by the other side, so they are confirmed.
 */
export async function sharingFamily() {
  const { familyId, members } = await makeFamily(4);
  const [a, b, c, d] = members as [
    (typeof members)[0],
    (typeof members)[0],
    (typeof members)[0],
    (typeof members)[0],
  ];
  const base = `/families/${familyId}/relationships`;
  const relate = (userId: string, otherId: string, kind: string, token = a.token) =>
    call('PUT', base, { token, body: { userId, otherId, kind } });
  const accept = (token: string, otherId: string, userId?: string) =>
    call('PATCH', base, { token, body: { otherId, userId } });

  await relate(a.user.id, b.user.id, 'spouse');
  await accept(b.token, a.user.id);
  await relate(a.user.id, c.user.id, 'parent');
  await accept(c.token, a.user.id);
  return { familyId, base, a, b, c, d, relate, accept };
}

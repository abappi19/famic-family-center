import { db } from '../db/client';
import { families, familyMembers } from '../db/schema';
import { signUp } from './api.fixture';

/** A family with the given number of members, the first an admin, created straight in the database. */
export async function makeFamily(memberCount = 2, currency = 'USD') {
  const members = [];
  for (let i = 0; i < memberCount; i++) members.push(await signUp(`m${i}`));
  const [family] = await db
    .insert(families)
    .values({ name: 'Test', currency, createdBy: members[0]!.user.id })
    .returning();
  await db.insert(familyMembers).values(
    members.map((m, i) => ({
      familyId: family!.id,
      userId: m.user.id as string,
      role: i === 0 ? ('admin' as const) : ('member' as const),
    })),
  );
  return { familyId: family!.id, members };
}

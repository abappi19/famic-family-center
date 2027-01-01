import { joinUrl } from '@famic/shared';
import { isCancel, select } from '@clack/prompts';
import QRCode from 'qrcode';

/** Waits until the center's `/health` answers, as a fresh deploy can take a few seconds. */
export async function waitForHealth(centerUrl: string, tries = 40, delayMs = 1000) {
  for (let i = 0; i < tries; i++) {
    if ((await fetch(`${centerUrl}/health`).catch(() => null))?.ok) return true;
    await new Promise((r) => setTimeout(r, delayMs));
  }
  return false;
}

export type OwnerInvite = { familyId: string; invite: { code: string; link: string } };

/**
 * Reserves the owner invite with the setup token (`POST /admin/api/v1/families`). Null once the
 * center has a family (409): `printOwnerInvite` then prints the family link.
 */
export async function reserveOwnerInvite(
  centerUrl: string,
  setupToken: string,
  name: string,
): Promise<OwnerInvite | null> {
  const res = await fetch(`${centerUrl}/admin/api/v1/families`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-famic-admin': '1' },
    body: JSON.stringify({ name, setupToken }),
  });
  if (res.status === 409) return null;
  if (!res.ok)
    throw new Error(`Reserving the owner invite failed: ${res.status} ${await res.text()}`);
  return (await res.json()) as OwnerInvite;
}

export async function printOwnerInvite(
  invite: OwnerInvite | null,
  centerApi: string,
  log = console.log,
) {
  if (!invite) {
    const link = joinUrl(centerApi);
    log('\nThis family center already has a family.');
    log(
      'To get back in on a new phone, sign in to Famic with the same Google account, then open this link:\n',
    );
    log(await QRCode.toString(link, { type: 'terminal', small: true }));
    log(link);
    return;
  }
  log('\nOwner invite: scan it with your phone, or open the link on it.');
  log(
    'Whoever uses it first becomes the owner and an admin of the family, so keep it to yourself.\n',
  );
  log(await QRCode.toString(invite.invite.link, { type: 'terminal', small: true }));
  log(invite.invite.link);
}

export type UnlinkedMember = { id: string; fullName: string; role: string };

/** `POST /admin/api/v1/claims` with the setup token. */
async function claims(centerApi: string, setupToken: string, userId?: string) {
  return fetch(`${centerApi}/admin/api/v1/claims`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-famic-admin': '1' },
    body: JSON.stringify({ setupToken, userId }),
  });
}

/**
 * Members who joined with a password and have no Google account, so they can't sign in. Empty on a
 * center from before claim codes (404).
 */
export async function unlinkedMembers(
  centerApi: string,
  setupToken: string,
): Promise<UnlinkedMember[]> {
  const res = await claims(centerApi, setupToken);
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`Listing members failed: ${res.status} ${await res.text()}`);
  return ((await res.json()) as { members: UnlinkedMember[] }).members;
}

export function printUnlinked(members: UnlinkedMember[], log = console.log) {
  if (!members.length) return;
  log("\nThese people can't sign in, because their account has no Google account yet:");
  for (const m of members) log(`  ${m.fullName} (${m.role})`);
}

/** Picks one member with a prompt, or none. Esc skips: the deploy is done by now. */
async function askMember(members: UnlinkedMember[]) {
  const picked = await select({
    message: 'Make a sign-in link for one of them?',
    options: [
      ...members.map((m) => ({ value: m.id, label: m.fullName })),
      { value: '', label: 'Not now' },
    ],
  });
  return isCancel(picked) ? '' : picked;
}

/**
 * After a rerun lists them: makes a claim link for the member picked, a join link whose first
 * Google sign-in becomes that member's, and prints it with its QR. Asks only in a terminal.
 */
export async function offerClaim(
  centerApi: string,
  setupToken: string,
  members: UnlinkedMember[],
  { ask = askMember, log = console.log, interactive = !!process.stdin.isTTY } = {},
) {
  if (!members.length) return;
  if (!interactive) {
    log('Run this again in a terminal to make a sign-in link for one of them.');
    return;
  }
  const id = await ask(members);
  const member = members.find((m) => m.id === id);
  if (!member) return;
  const res = await claims(centerApi, setupToken, member.id);
  // The deploy is done by now: say so and carry on.
  if (!res.ok) return log(`Couldn't make the sign-in link: ${res.status} ${await res.text()}`);
  const { invite } = (await res.json()) as { invite: { link: string } };
  log(`\nSign-in link for ${member.fullName}: open it on their phone and sign in with Google.`);
  log(
    `The Google account they use becomes ${member.fullName}'s sign-in, with the same family, role and data. The link works once, for 7 days, so keep it to them.\n`,
  );
  log(await QRCode.toString(invite.link, { type: 'terminal', small: true }));
  log(invite.link);
}

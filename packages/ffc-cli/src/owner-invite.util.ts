import { joinUrl } from '@famic/shared';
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

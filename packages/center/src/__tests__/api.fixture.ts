import { randomBytes } from 'node:crypto';

import { generateIdentity, generateSignedPrekey } from '@famic/crypto';

import { db } from '../db/client';
import { users } from '../db/schema';
import { createSession } from '../services/session.service';
import { toPublicUser } from '../utils/public-user.util';
import { app } from './app.fixture';

type Json = Record<string, any>;

/** Calls an app in-process and returns status and JSON body. */
export const callOn =
  (target: { handle(request: Request): Promise<Response> }) =>
  async (
    method: string,
    path: string,
    options: { token?: string; body?: unknown; ip?: string } = {},
  ) => {
    const response = await target.handle(
      new Request(`http://famic.test${path}`, {
        method,
        headers: {
          'content-type': 'application/json',
          // A fresh address per un-pinned call, so the blanket per-IP ceiling never trips across
          // unrelated tests. Tests that exercise a per-IP limit pin `ip` to repeat one address.
          'cf-connecting-ip': options.ip ?? nextIp(),
          ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
        },
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
      }),
    );
    return { status: response.status, body: (await response.json()) as Json };
  };

/** Calls the core app. */
export const call = callOn(app);

let ipCounter = 0;
function nextIp() {
  const n = ipCounter++;
  return `10.${(n >> 16) & 255}.${(n >> 8) & 255}.${n & 255}`;
}

let counter = 0;

/** A member made straight in the database, with a session: Google sign-in is the only way in over HTTP. */
export async function signUp(name = 'user') {
  counter += 1;
  const username = `${name}${counter}`;
  const [row] = await db
    .insert(users)
    .values({ username, fullName: `${name} ${counter}`, passwordHash: '!' })
    .returning();
  return { token: await createSession(row!.id), user: toPublicUser(row!) as Json, username };
}

/** Another session for a member made by `signUp`, as a second phone's sign-in would give. */
export const newSession = (member: { user: Json }) => createSession(member.user.id);

export const fakeKey = () => randomBytes(32).toString('base64');

/** Real keys from @famic/crypto, because the server checks the signatures. */
export function deviceKeys() {
  const identity = generateIdentity();
  const signed = generateSignedPrekey(identity, 1);
  return {
    identity,
    body: {
      name: 'Test phone',
      identityKey: identity.identity.publicKey,
      identityKeySignature: identity.identitySignature,
      signingKey: identity.signing.publicKey,
      signedPrekeyId: signed.keyId,
      signedPrekey: signed.keyPair.publicKey,
      signedPrekeySignature: signed.signature,
    },
  };
}

export async function registerDevice(token: string) {
  const { body } = await call('POST', '/devices', { token, body: deviceKeys().body });
  return body.device as Json;
}

/** Invite, accept and approve: the whole way into a family, as the owner and the joiner. */
export async function joinFamily(
  ownerToken: string,
  familyId: string,
  joiner: { token: string; user: Json },
) {
  const invite = await call('POST', `/families/${familyId}/invites`, { token: ownerToken });
  await call('POST', `/invites/${invite.body.invite.code}`, { token: joiner.token });
  await call('PATCH', `/families/${familyId}/members/${joiner.user.id}`, {
    token: ownerToken,
    body: { status: 'active' },
  });
}

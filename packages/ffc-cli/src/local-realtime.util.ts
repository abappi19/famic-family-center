import { createPrivateKey, randomUUID, sign } from 'node:crypto';

const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');

/**
 * Whether the local realtime service trusts the center's key: joins a device topic with a token the
 * key signed, as a device would. False when realtime refuses the token itself (it knows another key:
 * the stack was started with a different signing keys file, from another checkout or before the key
 * existed); null when it doesn't answer. Realtime reads the key only when its container is created,
 * so restarting the realtime container alone doesn't help, and `supabase stop` then `start` does.
 */
export async function realtimeTrustsKey(
  apiUrl: string,
  anonKey: string,
  privateJwk: string,
): Promise<boolean | null> {
  const jwk = JSON.parse(privateJwk);
  const now = Math.floor(Date.now() / 1000);
  const did = randomUUID();
  const input = `${b64({ alg: 'ES256', typ: 'JWT', kid: jwk.kid })}.${b64({
    sub: randomUUID(),
    did,
    role: 'authenticated',
    aud: 'authenticated',
    iat: now,
    exp: now + 60,
  })}`;
  const signature = sign('sha256', Buffer.from(input), {
    key: createPrivateKey({ key: jwk, format: 'jwk' }),
    dsaEncoding: 'ieee-p1363',
  });
  const socket = new WebSocket(
    `${apiUrl.replace(/^http/, 'ws')}/realtime/v1/websocket?apikey=${anonKey}&vsn=1.0.0`,
  );
  return new Promise((resolve) => {
    const done = (value: boolean | null) => {
      clearTimeout(timer);
      socket.close();
      resolve(value);
    };
    const timer = setTimeout(() => done(null), 20_000);
    socket.addEventListener('error', () => done(null));
    socket.addEventListener('open', () =>
      socket.send(
        JSON.stringify({
          topic: `realtime:d:${did}`,
          event: 'phx_join',
          ref: '1',
          payload: {
            config: { private: true },
            access_token: `${input}.${signature.toString('base64url')}`,
          },
        }),
      ),
    );
    socket.addEventListener('message', (event) => {
      const frame = JSON.parse(String(event.data));
      if (frame.event !== 'phx_reply' || frame.ref !== '1') return;
      // JwtSignatureError, JwtSignerError (unknown kid): the token. Anything else is past it.
      done(!String(frame.payload?.response?.reason ?? '').startsWith('Jwt'));
    });
  });
}

/** Whether the lite center's `/ws` socket opens at its public address; null when it doesn't answer. */
export function wsOpens(apiUrl: string): Promise<true | null> {
  const socket = new WebSocket(`${apiUrl.replace(/^http/, 'ws')}/ws`);
  return new Promise((resolve) => {
    const done = (value: true | null) => {
      clearTimeout(timer);
      socket.close();
      resolve(value);
    };
    const timer = setTimeout(() => done(null), 10_000);
    socket.addEventListener('error', () => done(null));
    socket.addEventListener('open', () => done(true));
  });
}

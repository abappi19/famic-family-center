// Joins private Realtime topics on the local stack with a token signed by the center's own key
// (.local-secrets.env) and checks the policies in supabase/migrations/*_famic_realtime_policies.sql.
// Seeds three users and a family, then deletes them. Usage: node scripts/test-realtime-rls.mjs
import { createPrivateKey, randomUUID, sign } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const jwk = JSON.parse(
  readFileSync(join(root, '.local-secrets.env'), 'utf8').match(/^FAMIC_REALTIME_JWK=(.*)$/m)[1],
);
const ANON =
  process.env.ANON_KEY ??
  spawnSync('sh', ['-c', 'supabase status -o json --workdir ' + root], {
    encoding: 'utf8',
    env: { ...process.env, DOCKER_HOST: process.env.DOCKER_HOST ?? '' },
  }).stdout.match(/"ANON_KEY": "([^"]+)"/)?.[1];
const psql = (q) =>
  spawnSync(
    'psql',
    ['-h', '127.0.0.1', '-p', '54322', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c', q],
    {
      env: { ...process.env, PGPASSWORD: 'postgres' },
      encoding: 'utf8',
    },
  );

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function mint(sub, did) {
  const now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: 'ES256', typ: 'JWT', kid: jwk.kid });
  const body = b64({
    sub,
    did,
    role: 'authenticated',
    aud: 'authenticated',
    iat: now,
    exp: now + 900,
  });
  const sig = sign('sha256', Buffer.from(`${head}.${body}`), {
    key: createPrivateKey({ key: jwk, format: 'jwk' }),
    dsaEncoding: 'ieee-p1363',
  });
  return `${head}.${body}.${sig.toString('base64url')}`;
}

/** Joins a private channel and answers 'ok' or the server's error. */
function joinTopic(topic, token, extra = {}) {
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:54321/realtime/v1/websocket?apikey=${ANON}&vsn=1.0.0`);
    const done = (v) => {
      ws.close();
      resolve(v);
    };
    const timer = setTimeout(() => done('timeout'), 8000);
    ws.addEventListener('open', () =>
      ws.send(
        JSON.stringify({
          topic: `realtime:${topic}`,
          event: 'phx_join',
          ref: '1',
          join_ref: '1',
          payload: {
            config: { private: true, broadcast: { self: true }, presence: { key: '' }, ...extra },
            access_token: token,
          },
        }),
      ),
    );
    ws.addEventListener('message', (m) => {
      const msg = JSON.parse(m.data);
      if (msg.event === 'phx_reply' && msg.ref === '1') {
        clearTimeout(timer);
        done(msg.payload.status === 'ok' ? 'ok' : JSON.stringify(msg.payload.response));
      }
      if (msg.event === 'system' && msg.payload?.status === 'error') {
        clearTimeout(timer);
        done(`denied: ${msg.payload.message}`);
      }
    });
  });
}

/** Joins a topic and collects its broadcasts until `stop()`. */
function listen(topic, token) {
  const got = [];
  const ws = new WebSocket(`ws://127.0.0.1:54321/realtime/v1/websocket?apikey=${ANON}&vsn=1.0.0`);
  const joined = new Promise((resolve) => {
    ws.addEventListener('open', () =>
      ws.send(
        JSON.stringify({
          topic: `realtime:${topic}`,
          event: 'phx_join',
          ref: '1',
          payload: { config: { private: true }, access_token: token },
        }),
      ),
    );
    ws.addEventListener('message', (m) => {
      const msg = JSON.parse(m.data);
      if (msg.event === 'phx_reply' && msg.ref === '1') resolve(msg.payload.status);
      if (msg.event === 'broadcast') got.push(msg.payload);
    });
  });
  return { joined, got, stop: () => ws.close() };
}

/** What the app does for typing and viewing: a REST broadcast to the person's topic, no join. */
const broadcast = (topic, token, payload) =>
  fetch('http://127.0.0.1:54321/realtime/v1/api/broadcast', {
    method: 'POST',
    headers: { apikey: ANON, authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ messages: [{ topic, event: 'typing', payload, private: true }] }),
  }).then((r) => r.status);

const [A, B, C, F, devA, devB, devC] = Array.from({ length: 7 }, randomUUID);
const seed = psql(`insert into users (id, username, full_name, password_hash) values
  ('${A}','a-' || substr('${A}',1,8),'A','x'), ('${B}','b-' || substr('${B}',1,8),'B','x'), ('${C}','c-' || substr('${C}',1,8),'C','x');
  insert into families (id, name, created_by) values ('${F}','t','${A}');
  insert into family_members (family_id, user_id, status) values ('${F}','${A}','active'), ('${F}','${B}','active');`);

if (seed.status !== 0) {
  console.error(seed.stderr);
  process.exit(2);
}
const tokenA = mint(A, devA);
const tokenC = mint(C, devC);
const cases = [
  ['A joins d:A', 'd:' + devA, tokenA, 'ok'],
  ['A joins d:B', 'd:' + devB, tokenA, 'denied'],
  ['A joins u:A', 'u:' + A, tokenA, 'ok'],
  ['A joins u:B', 'u:' + B, tokenA, 'denied'],
  ['A joins f:family (member)', 'f:' + F, tokenA, 'ok'],
  ['C joins f:family (outsider)', 'f:' + F, tokenC, 'denied'],
  ['no token', 'd:' + devA, ANON, 'denied'],
];
let failed = 0;
try {
  for (const [name, topic, token, want] of cases) {
    const got = await joinTopic(topic, token);
    const pass = want === 'ok' ? got === 'ok' : got !== 'ok';
    if (!pass) failed++;
    console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}: ${got.slice(0, 90)}`);
  }
  const inbox = listen('u:' + B, mint(B, devB));
  if ((await inbox.joined) !== 'ok') failed++;
  await broadcast('u:' + B, tokenA, { from: 'A' });
  await broadcast('u:' + B, tokenC, { from: 'C' });
  await new Promise((r) => setTimeout(r, 1500));
  inbox.stop();
  const from = inbox.got.map((m) => m.payload.from).join(',');
  const hints = from === 'A';
  if (!hints) failed++;
  console.log(
    `${hints ? 'PASS' : 'FAIL'}  REST hint to u:B: from family member A arrives, from outsider C not (got "${from}")`,
  );
  const share = psql(
    `select famic.shares_family('${A}','${B}') a_b, famic.shares_family('${A}','${C}') a_c`,
  );
  console.log(share.stdout.trim().split('\n')[2]);
} finally {
  psql(
    `delete from families where id = '${F}'; delete from users where id in ('${A}','${B}','${C}');`,
  );
}
process.exit(failed ? 1 : 0);

/**
 * Load test for one family center: N members, each with a realtime socket on its device topic,
 * sending a direct message every 10-30 s (POST /envelopes). The recipient hears the realtime nudge,
 * pulls (GET /envelopes) and acks (POST /envelopes/ack), as the app does.
 *
 *   bun load-test/run.ts <api host> <members file> <steps, e.g. 10,50,100> [seconds per step]
 *
 * The members file is seed.sql's output: `token deviceId` per line. Ciphertext is random filler of
 * a typical text message's size; the center can't tell. Every process stops when the run ends.
 */
const [host, file, stepsArg, secondsArg] = process.argv.slice(2);
if (!host || !file || !stepsArg) throw new Error('usage: run.ts <host> <members file> <steps> [s]');
const api = `https://${host}/functions/v1`;
const stepSeconds = Number(secondsArg ?? 90);
const members = (await Bun.file(file).text())
  .trim()
  .split('\n')
  .map((line) => {
    const [token, deviceId] = line.split(' ');
    return { token: token!, deviceId: deviceId! };
  });

const descriptor = (await (await fetch(`${api}/famic-center`)).json()) as {
  endpoints: { realtime: { url: string; anonKey: string } };
};
const { url: realtimeUrl, anonKey } = descriptor.endpoints.realtime;
const ciphertext = Buffer.from(crypto.getRandomValues(new Uint8Array(450))).toString('base64');

type Stats = { sends: number[]; errors: number; limited: number; nudges: number; pulls: number };
let stats: Stats;
const reset = () => (stats = { sends: [], errors: 0, limited: 0, nudges: 0, pulls: 0 });
reset();

const call = (token: string, method: string, path: string, body?: unknown) =>
  fetch(`${api}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const count = (res: Response | null) => {
  if (!res || res.status >= 500 || res.status === 0) stats.errors++;
  else if (res.status === 429) stats.limited++;
  else if (!res.ok) stats.errors++;
};

type Live = { stop: () => void };

/** One member: a socket that pulls and acks on every nudge, and a send timer. */
async function start(i: number): Promise<Live> {
  const me = members[i]!;
  const tokenRes = await call(me.token, 'POST', '/v1/realtime/token').catch(() => null);
  const jwt = tokenRes?.ok ? ((await tokenRes.json()) as { token: string }).token : null;
  if (!jwt) count(tokenRes ?? null);
  let socket: WebSocket | null = null;
  let heartbeat: Timer | undefined;
  if (jwt) {
    socket = new WebSocket(
      `${realtimeUrl.replace(/^http/, 'ws')}/realtime/v1/websocket?apikey=${anonKey}&vsn=1.0.0`,
    );
    socket.addEventListener('open', () => {
      socket!.send(
        JSON.stringify({
          topic: `realtime:d:${me.deviceId}`,
          event: 'phx_join',
          ref: '1',
          payload: { config: { private: true, broadcast: { self: false } }, access_token: jwt },
        }),
      );
      heartbeat = setInterval(
        () =>
          socket!.send(
            JSON.stringify({ topic: 'phoenix', event: 'heartbeat', ref: 'h', payload: {} }),
          ),
        25_000,
      );
    });
    socket.addEventListener('error', () => stats.errors++);
    socket.addEventListener('message', async (event) => {
      const frame = JSON.parse(String(event.data));
      if (frame.event !== 'broadcast') return;
      stats.nudges++;
      const pulled = await call(me.token, 'GET', '/envelopes').catch(() => null);
      count(pulled);
      if (!pulled?.ok) return;
      const { envelopes } = (await pulled.json()) as { envelopes: { id: string }[] };
      stats.pulls++;
      if (envelopes.length)
        count(
          await call(me.token, 'POST', '/envelopes/ack', {
            ids: envelopes.map((e) => e.id),
          }).catch(() => null),
        );
    });
  }
  let sendTimer: Timer;
  const send = async () => {
    sendTimer = setTimeout(send, 10_000 + Math.random() * 20_000);
    const peers = live.length;
    let to = Math.floor(Math.random() * peers);
    if (to === i) to = (to + 1) % peers;
    const t0 = performance.now();
    const res = await call(me.token, 'POST', '/envelopes', {
      messages: [{ deviceId: members[to]!.deviceId, ciphertext }],
      hint: 'message',
    }).catch(() => null);
    if (res?.ok) stats.sends.push(performance.now() - t0);
    else count(res);
  };
  sendTimer = setTimeout(send, Math.random() * 20_000);
  return {
    stop: () => {
      clearTimeout(sendTimer);
      clearInterval(heartbeat);
      socket?.close();
    },
  };
}

const live: Live[] = [];
const pct = (xs: number[], p: number) =>
  xs.length ? Math.round([...xs].sort((a, b) => a - b)[Math.floor((xs.length - 1) * p)]!) : 0;

console.log('N\tsends\tp50ms\tp95ms\terrors\t429s\tnudges\terror%');
for (const n of stepsArg.split(',').map(Number)) {
  if (n > members.length) break;
  // Start the new members spread over 10 s, so sign-in isn't one burst.
  const adding = n - live.length;
  for (let i = live.length; i < n; i++) {
    live.push(await start(i));
    await Bun.sleep(10_000 / adding);
  }
  reset();
  await Bun.sleep(stepSeconds * 1000);
  const total = stats.sends.length + stats.errors;
  console.log(
    [
      n,
      stats.sends.length,
      pct(stats.sends, 0.5),
      pct(stats.sends, 0.95),
      stats.errors,
      stats.limited,
      stats.nudges,
      total ? ((100 * stats.errors) / total).toFixed(1) : '0',
    ].join('\t'),
  );
  if (pct(stats.sends, 0.95) > 1000 || (total && stats.errors / total > 0.01)) {
    console.log('Stopped: p95 over 1 s or errors over 1%.');
    break;
  }
}
for (const m of live) m.stop();
process.exit(0);

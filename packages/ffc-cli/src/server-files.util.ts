import { createHmac, randomBytes } from 'node:crypto';

import type { Reach } from './args.util.ts';

/** The supabase/supabase commit whose `docker/` folder the server runs; bump it to move Supabase on. */
export const SUPABASE_DOCKER_REF = '8faa2c4c419810adb1bc8f8afe39e98903702b61';
export const COMPOSE_PROJECT = 'famic-center';
export const OVERRIDE_FILE = 'docker-compose.famic.yml';

const b64url = (v: string | Buffer) => Buffer.from(v).toString('base64url');
const hex = (n: number) => randomBytes(n).toString('hex');
const b64 = (n: number) => randomBytes(n).toString('base64');

export function hs256Jwt(payload: object, secret: string): string {
  const input = `${b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))}.${b64url(JSON.stringify(payload))}`;
  return `${input}.${createHmac('sha256', secret).update(input).digest('base64url')}`;
}

/** Every secret in Supabase's `.env.example`, made the way its `utils/generate-keys.sh` makes them. */
export function stackSecrets(now = Math.floor(Date.now() / 1000)): Record<string, string> {
  const jwtSecret = b64(30);
  const key = (role: string) =>
    hs256Jwt({ role, iss: 'supabase', iat: now, exp: now + 5 * 365 * 24 * 3600 }, jwtSecret);
  return {
    JWT_SECRET: jwtSecret,
    ANON_KEY: key('anon'),
    SERVICE_ROLE_KEY: key('service_role'),
    SECRET_KEY_BASE: b64(48),
    REALTIME_DB_ENC_KEY: hex(8),
    VAULT_ENC_KEY: hex(16),
    PG_META_CRYPTO_KEY: b64(24),
    LOGFLARE_PUBLIC_ACCESS_TOKEN: b64(24),
    LOGFLARE_PRIVATE_ACCESS_TOKEN: b64(24),
    S3_PROTOCOL_ACCESS_KEY_ID: hex(16),
    S3_PROTOCOL_ACCESS_KEY_SECRET: hex(32),
    MINIO_ROOT_PASSWORD: hex(16),
    POSTGRES_PASSWORD: hex(16),
    DASHBOARD_PASSWORD: hex(16),
    POOLER_TENANT_ID: 'famic',
  };
}

/** Sets `KEY=value` lines in an env file's text: replaces the line if it is there, else appends. */
export function setEnvLines(text: string, values: Record<string, string>): string {
  let out = text.endsWith('\n') || !text ? text : `${text}\n`;
  for (const [k, v] of Object.entries(values)) {
    const line = new RegExp(`^${k}=.*$`, 'm');
    out = line.test(out) ? out.replace(line, () => `${k}=${v}`) : `${out}${k}=${v}\n`;
  }
  return out;
}

/**
 * What realtime verifies tokens with: the center's ES256 public key (the tokens devices join with)
 * and the HS256 secret (the anon key), in the "EC public + legacy symmetric" shape Supabase's
 * compose file describes for `API_JWT_JWKS`.
 */
export function realtimeJwks(privateJwk: string, jwtSecret: string): string {
  const { kty, crv, x, y, kid } = JSON.parse(privateJwk);
  return JSON.stringify({
    keys: [
      { kty, crv, x, y, kid, alg: 'ES256', use: 'sig', key_ops: ['verify'] },
      { kty: 'oct', k: b64url(jwtSecret), alg: 'HS256', use: 'sig', key_ops: ['verify'] },
    ],
  });
}

/** The port the Kong gateway is published on for a tunnel or Funnel; only this machine reaches it. */
export const GATEWAY_PORT = 8000;

const front = (domain: string, reach: Reach) => {
  if (reach === 'funnel')
    return { gateway: `["127.0.0.1:${GATEWAY_PORT}:8000"]`, extra: '', volumes: '' };
  if (reach === 'tunnel')
    return {
      gateway: '!reset []',
      extra: `  cloudflared:
    image: cloudflare/cloudflared:latest
    restart: unless-stopped
    command: tunnel --no-autoupdate run --url http://api-gw:8000
    environment:
      TUNNEL_TOKEN: \${FAMIC_TUNNEL_TOKEN}
`,
      volumes: '',
    };
  const port = domain.split(':')[1];
  // A port in the domain is for trying it out locally, where 80 and 443 are often taken.
  const ports = port ? [`${port}:${port}`] : ['80:80', '443:443', '443:443/udp'];
  return {
    gateway: '!reset []',
    extra: `  caddy:
    image: caddy:2
    restart: unless-stopped
    command: caddy reverse-proxy --from ${domain} --to api-gw:8000
    ports: [${ports.map((p) => `"${p}"`).join(', ')}]
    volumes: [caddy-data:/data]
${port ? '' : turnService(domain)}`,
    volumes: 'volumes:\n  caddy-data:\n',
  };
};

/** The UDP ports coturn relays media on; the provider's firewall opens the same range. */
export const TURN_RELAY_PORTS = [49160, 49200] as const;

/** Where TURN must never relay to: this host, its private networks and Docker's. */
const DENIED_PEERS = [
  '0.0.0.0-0.255.255.255',
  '10.0.0.0-10.255.255.255',
  '100.64.0.0-100.127.255.255',
  '127.0.0.0-127.255.255.255',
  '169.254.0.0-169.254.255.255',
  '172.16.0.0-172.31.255.255',
  '192.168.0.0-192.168.255.255',
  '::1',
  'fc00::-fdff:ffff:ffff:ffff:ffff:ffff:ffff:ffff',
  'fe80::-febf:ffff:ffff:ffff:ffff:ffff:ffff:ffff',
];

/**
 * coturn for calls, on the host network so the relay range needs no port mapping. Logins are the
 * time-limited ones the center makes from FAMIC_TURN_SECRET (`use-auth-secret`). The image's
 * entrypoint expands `$FAMIC_TURN_SECRET` (from famic.env) and `$(detect-external-ip)`, the public
 * IP a cloud server's 1:1 NAT hides from its interfaces; `--external-ip` gives it as public/private so
 * relays are advertised on the public IP and coturn maps it back to the private one. Its own private address stays allowed as a
 * peer: when both phones need a relay, each one's peer is the other's relay on this same host.
 * ponytail: plain 3478 only, no TLS on 5349; that needs Caddy's certificate and its renewals.
 */
const turnService = (domain: string) => `  coturn:
    image: coturn/coturn:4.7
    restart: unless-stopped
    network_mode: host
    env_file: [famic.env]
    command:
      - --log-file=stdout
      - --no-cli
      - --no-tls
      - --no-dtls
      - --fingerprint
      - --use-auth-secret
      - --static-auth-secret=$$FAMIC_TURN_SECRET
      - --realm=${domain}
      - --listening-port=3478
      - --min-port=${TURN_RELAY_PORTS[0]}
      - --max-port=${TURN_RELAY_PORTS[1]}
      - --external-ip=$$(detect-external-ip)/$$(hostname -I | awk '{print $$1}')
      - --no-multicast-peers
      - --allowed-peer-ip=$$(hostname -I | awk '{print $$1}')
${DENIED_PEERS.map((ip) => `      - --denied-peer-ip=${ip}`).join('\n')}
`;

/**
 * Laid over Supabase's own compose file: realtime trusts the center's key, the functions get the
 * center's secrets, and the front door for `reach` is the only way in from outside: Caddy on 80 and
 * 443, a cloudflared container, or the gateway on localhost for Tailscale Funnel.
 */
export function composeOverride(domain: string, reach: Reach = 'caddy', small = false): string {
  const f = front(domain, reach);
  // A profile nobody turns on keeps a service from starting. The center reaches Postgres directly,
  // so the pooler and the Data API (locked by the migrations anyway) only take memory, and
  // imgproxy can't resize attachments it can't read. Studio and its meta service go too on a small
  // server, where they alone would push it into swap.
  const off = ['rest', 'supavisor', 'imgproxy', ...(small ? ['studio', 'meta'] : [])]
    .map((name) => `  ${name}:\n    profiles: [off]\n`)
    .join('');
  return `# Written by ffc on every run; edits are lost.
services:
  realtime:
    environment:
      API_JWT_JWKS: \${FAMIC_REALTIME_JWKS}
  functions:
    env_file: [famic.env]
  api-gw:
    ports: ${f.gateway}
  storage:
    depends_on: !override
      db:
        condition: service_healthy
    environment:
      ENABLE_IMAGE_TRANSFORMATION: "false"
${off}${f.extra}${f.volumes}`;
}

/** Below this much memory the server runs without Studio. A $5 VPS has 512 MB. */
export const SMALL_SERVER_BYTES = 2 * 1024 ** 3;

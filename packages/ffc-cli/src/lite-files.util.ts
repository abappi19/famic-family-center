import { DENIED_PEERS, TURN_RELAY_PORTS } from './turn.const.ts';

/** Where the lite center listens; only Caddy, on the same host, talks to it. */
export const LITE_PORT = 8787;

/** The lite center's folder layout under `ffcHome()/lite`. */
export const litePaths = (home: string) => ({
  env: `${home}/center.env`,
  releases: `${home}/releases`,
  current: `${home}/current`,
  binary: `${home}/current/famic-center`,
  attachments: `${home}/data/attachments`,
  backups: `${home}/backups`,
  cloudflared: `${home}/cloudflared.env`,
});

/** Caddy gets the certificate and passes HTTP and the `/ws` upgrade through. */
export const caddyfile = (domain: string) => `# Written by ffc on every run; edits are lost.
${domain} {
	reverse_proxy 127.0.0.1:${LITE_PORT}
}
`;

/**
 * Small Postgres for one family: about 45 MB with the center's pool of 3. Only localhost, so the
 * password in center.env never crosses the network.
 */
export const postgresConf = `# Written by ffc on every run; edits are lost.
shared_buffers = 16MB
max_connections = 10
work_mem = 2MB
maintenance_work_mem = 16MB
effective_cache_size = 64MB
listen_addresses = 'localhost'
`;

/**
 * coturn from the OS package, with the same options as the full stack's container. On the host
 * there's no `detect-external-ip`, so ffc writes the public and private addresses it found.
 */
export const turnserverConf = (o: {
  domain: string;
  secret: string;
  publicIp: string;
  privateIp: string;
}) => `# Written by ffc on every run; edits are lost.
listening-port=3478
min-port=${TURN_RELAY_PORTS[0]}
max-port=${TURN_RELAY_PORTS[1]}
realm=${o.domain}
use-auth-secret
static-auth-secret=${o.secret}
external-ip=${o.publicIp}${o.privateIp === o.publicIp ? '' : `/${o.privateIp}`}
no-cli
no-tls
no-dtls
fingerprint
no-multicast-peers
allowed-peer-ip=${o.privateIp}
${DENIED_PEERS.map((ip) => `denied-peer-ip=${ip}`).join('\n')}
`;

/** The center as a system service run by the user who ran ffc. */
export const centerUnit = (
  home: string,
  user: string,
) => `# Written by ffc on every run; edits are lost.
[Unit]
Description=Famic family center (lite)
After=network-online.target postgresql.service
Wants=network-online.target
Requires=postgresql.service

[Service]
User=${user}
EnvironmentFile=${litePaths(home).env}
ExecStart=${litePaths(home).binary}
Restart=always
RestartSec=2
MemoryHigh=300M

[Install]
WantedBy=multi-user.target
`;

/** cloudflared on this machine for a Cloudflare Tunnel; its token is in cloudflared.env (TUNNEL_TOKEN). */
export const cloudflaredUnit = (
  home: string,
  user: string,
  bin: string,
) => `# Written by ffc on every run; edits are lost.
[Unit]
Description=Famic family center Cloudflare Tunnel
After=network-online.target
Wants=network-online.target

[Service]
User=${user}
EnvironmentFile=${litePaths(home).cloudflared}
ExecStart=${bin} tunnel --no-autoupdate run --url http://127.0.0.1:${LITE_PORT}
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
`;

/** The nightly dump, kept 14 days (what the privacy policy promises). ffc also runs it before an update. */
export const backupUnits = (home: string, user: string) => {
  const { env, backups } = litePaths(home);
  return {
    service: `# Written by ffc on every run; edits are lost.
[Unit]
Description=Famic family center backup (pg_dump, kept 14 days)

[Service]
Type=oneshot
User=${user}
EnvironmentFile=${env}
ExecStart=/bin/sh -c 'mkdir -p ${backups} && pg_dump -Fc -f ${backups}/famic-$$(date +%%Y%%m%%d-%%H%%M%%S).dump "$$DATABASE_URL" && find ${backups} -name "famic-*.dump" -mtime +14 -delete'
`,
    timer: `# Written by ffc on every run; edits are lost.
[Unit]
Description=Nightly Famic family center backup

[Timer]
OnCalendar=*-*-* 03:30:00
RandomizedDelaySec=30m
Persistent=true

[Install]
WantedBy=timers.target
`,
  };
};

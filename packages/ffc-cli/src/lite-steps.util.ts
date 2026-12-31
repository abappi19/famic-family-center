import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { networkInterfaces } from 'node:os';

import type { Reach } from './args.util.ts';
import { liteHome, type Context } from './context.util.ts';
import { newToken } from './keys.util.ts';
import {
  backupUnits,
  caddyfile,
  centerUnit,
  cloudflaredUnit,
  LITE_PORT,
  litePaths,
  postgresConf,
  turnserverConf,
} from './lite-files.util.ts';
import {
  currentLite,
  downloadLite,
  latestLite,
  pruneLite,
  switchLite,
  type LiteRelease,
} from './lite-update.util.ts';
import { publicIp } from './machine.util.ts';
import { wsOpens } from './local-realtime.util.ts';
import { waitForHealth } from './owner-invite.util.ts';
import { exec } from './run.util.ts';
import { SETUP_TOKEN, trustProxy, TURN_SECRET } from './secrets.const.ts';
import { readEnvFile, resolveSecrets, writeEnvFile } from './state.util.ts';
import { REACH_FIX } from './server-steps.util.ts';
import { inviteStep, type Step } from './steps.util.ts';

/** Caddy and coturn only where Caddy is the way in; a tunnel or Funnel needs neither. */
const aptFor = (reach: Reach) =>
  reach === 'caddy' ? ['postgresql', 'caddy', 'coturn'] : ['postgresql'];

/** This machine's first private IPv4 address: coturn lets the relay reach itself there. */
const privateIp = () =>
  Object.values(networkInterfaces())
    .flat()
    .find((a) => a?.family === 'IPv4' && !a.internal)?.address ?? '127.0.0.1';

/**
 * Every step of the lite center on this machine (Linux, apt, systemd): Postgres, Caddy and coturn
 * from the OS packages, the center as one binary from the newest lite release. Rerunnable: the keys
 * and the database password are kept, and a rerun is the update, with a dump first and a rollback
 * when the new release doesn't answer.
 */
export function liteSteps(c: Context, log = console.log): Step[] {
  const p = litePaths(liteHome());
  const asRoot = process.getuid?.() === 0;
  const root = (args: string[], input?: string) =>
    asRoot ? exec(args[0]!, args.slice(1), c.env, input) : exec('sudo', args, c.env, input);
  const write = async (file: string, body: string, mode = '644') => {
    await root(['dd', `of=${file}`, 'status=none'], body);
    await root(['chmod', mode, file]);
  };
  // `id`, since Bun's userInfo() can answer "unknown" where there's no login session.
  const user = spawnSync('id', ['-un'], { encoding: 'utf8' }).stdout.trim();
  const domain = c.domain as string;
  const APT = aptFor(c.reach);
  let values: Record<string, string> = {};
  let release: LiteRelease | null = null;
  let previous: string | null = null;
  let before: { reach: Reach; domain: string } | null = null;

  return [
    {
      title: 'Check this is a Linux server with apt and systemd',
      run: () => {
        for (const bin of ['apt-get', 'systemctl'])
          if (spawnSync(bin, ['--version'], { stdio: 'ignore' }).status !== 0)
            throw new Error(`The lite center needs ${bin} (Ubuntu or Debian with systemd).`);
      },
    },
    {
      title: `Install ${APT.join(', ')} (apt)`,
      note: `$ sudo apt-get install -y ${APT.join(' ')}`,
      run: async () => {
        const missing = APT.filter(
          (pkg) => spawnSync('dpkg', ['-s', pkg], { stdio: 'ignore' }).status !== 0,
        );
        if (!missing.length) return;
        await root(['apt-get', 'update', '-q']);
        await root([
          'env',
          'DEBIAN_FRONTEND=noninteractive',
          'apt-get',
          'install',
          '-y',
          '-q',
          ...missing,
        ]);
      },
    },
    {
      title: 'Add a 512 MB swap file for rare peaks (vm.swappiness=10), when there is no swap',
      run: async () => {
        // A safety net, not a need: a container or some VPS kinds can't swap, and that's fine.
        try {
          await write('/etc/sysctl.d/99-famic.conf', 'vm.swappiness=10\n');
          await root(['sysctl', '-q', '-p', '/etc/sysctl.d/99-famic.conf']);
          if ((await exec('swapon', ['--show', '--noheadings'], c.env)).trim()) return;
          await root([
            'sh',
            '-c',
            'fallocate -l 512M /swapfile && chmod 600 /swapfile && mkswap -q /swapfile && swapon /swapfile && echo "/swapfile none swap sw 0 0" >> /etc/fstab',
          ]);
        } catch {
          await root(['rm', '-f', '/swapfile']).catch(() => {});
          log('This server does not allow a swap file; carrying on without one.');
        }
      },
    },
    ...(c.trim
      ? [
          {
            title: 'Turn off the SSM agent and snapd (about 40 MB back)',
            run: async () => {
              // Lightsail runs the SSM agent as a snap; either may be missing, which is fine.
              await root([
                'sh',
                '-c',
                'snap stop --disable amazon-ssm-agent 2>/dev/null; systemctl disable --now snapd.service snapd.socket snapd.seeded.service 2>/dev/null; true',
              ]);
            },
          },
        ]
      : []),
    {
      title: 'Make the center keys and the database password, keeping any made before',
      note: `${p.env}; values are never printed`,
      run: () => {
        const have = readEnvFile(p.env);
        // A center made before FAMIC_REACH existed was reached through Caddy.
        if (have.DATABASE_URL)
          before = {
            reach: (have.FAMIC_REACH ?? 'caddy') as Reach,
            domain: have.FAMIC_PUBLIC_URL?.replace(/^https:\/\//, '') ?? '',
          };
        const { FAMIC_REALTIME_JWK: _realtime, ...secrets } = resolveSecrets(have, c.centerUrl);
        values = {
          ...secrets,
          DATABASE_URL: have.DATABASE_URL || `postgres://famic:${newToken()}@127.0.0.1:5432/famic`,
          DATABASE_POOL: '3',
          PORT: String(LITE_PORT),
          ATTACHMENTS_DIR: p.attachments,
          // Caddy and Funnel set x-forwarded-for to the caller's address; Cloudflare sets its own header.
          TRUST_PROXY: trustProxy(c.reach === 'tunnel' ? 'tunnel' : 'local'),
          FAMIC_REACH: c.reach,
          // The same upload choices a Supabase project keeps in its storage bucket.
          FAMIC_UPLOADS: c.uploads,
          FAMIC_UPLOAD_CAP: String(c.cap),
          // coturn runs only beside Caddy: a tunnel or Funnel carries no UDP, so calls stay direct-only.
          ...(c.reach === 'caddy' ? { [TURN_SECRET]: have[TURN_SECRET] || newToken() } : {}),
        };
        writeEnvFile(p.env, values);
      },
    },
    {
      title: 'Turn off the way in used before, when the reach changed',
      note: 'Caddy and coturn, the cloudflared service, or the Funnel',
      run: async () => {
        if (!before || before.reach === c.reach) return;
        // Each may already be gone, which is fine.
        const quietly = (args: string[]) => root(args).catch(() => {});
        if (before.reach === 'caddy')
          await quietly(['systemctl', 'disable', '--now', 'caddy', 'coturn']);
        if (before.reach === 'tunnel') {
          await quietly(['systemctl', 'disable', '--now', 'famic-cloudflared']);
          await quietly(['rm', '-f', '/etc/systemd/system/famic-cloudflared.service']);
        }
        if (before.reach === 'funnel')
          await quietly([
            'tailscale',
            'funnel',
            `--https=${before.domain.split(':')[1] ?? 443}`,
            'off',
          ]);
      },
    },
    {
      title: 'Set up Postgres: small settings, localhost only, the famic role and database',
      run: async () => {
        const version = readdirSync('/etc/postgresql').sort().pop();
        if (!version) throw new Error('Postgres is not installed: /etc/postgresql is empty.');
        await write(`/etc/postgresql/${version}/main/conf.d/famic.conf`, postgresConf);
        await root(['systemctl', 'restart', 'postgresql']);
        const password = new URL(values.DATABASE_URL as string).password;
        const pg = (sql: string) =>
          asRoot
            ? exec('su', ['postgres', '-c', 'psql -q -v ON_ERROR_STOP=1 -At'], c.env, sql)
            : exec(
                'sudo',
                ['-u', 'postgres', 'psql', '-q', '-v', 'ON_ERROR_STOP=1', '-At'],
                c.env,
                sql,
              );
        // The password is base64url, so it needs no quoting beyond the literal's.
        await pg(`do $$ begin
  if not exists (select from pg_roles where rolname = 'famic') then
    create role famic login password '${password}';
  else
    alter role famic login password '${password}';
  end if;
end $$;`);
        if (!(await pg("select 1 from pg_database where datname = 'famic';")).trim())
          await pg('create database famic owner famic;');
      },
    },
    {
      title: 'Download the newest lite release and check its sha256',
      note: 'from the lite-latest release (lite.json)',
      run: async () => {
        release = await latestLite(process.arch);
        mkdirSync(p.releases, { recursive: true });
        await downloadLite(p, release);
        previous = currentLite(p);
        log(
          `Lite ${release.version}${previous && previous !== release.version ? ` (was ${previous})` : ''}`,
        );
      },
    },
    {
      title: {
        caddy: 'Write the Caddyfile, coturn config and systemd units',
        tunnel: 'Write the tunnel token and the cloudflared and center systemd units',
        funnel: 'Write the systemd units',
      }[c.reach],
      run: async () => {
        if (c.reach === 'caddy') {
          await write('/etc/caddy/Caddyfile', caddyfile(domain));
          const ip = await publicIp();
          if (!ip) throw new Error("Cannot find this server's public IP address for coturn.");
          await write(
            '/etc/turnserver.conf',
            turnserverConf({
              domain: domain.split(':')[0] as string,
              secret: values[TURN_SECRET] as string,
              publicIp: ip,
              privateIp: privateIp(),
            }),
            '640',
          );
          await root(['chown', 'root:turnserver', '/etc/turnserver.conf']);
        }
        if (c.reach === 'tunnel') {
          // The wizard hands the token over in the environment; a rerun keeps the saved one.
          const token = c.env.FAMIC_TUNNEL_TOKEN || readEnvFile(p.cloudflared).TUNNEL_TOKEN;
          if (!token)
            throw new Error(
              'No tunnel token. Run the install line again and pick Cloudflare Tunnel.',
            );
          writeEnvFile(p.cloudflared, { TUNNEL_TOKEN: token });
          const bin = (await exec('sh', ['-c', 'command -v cloudflared'], c.env)).trim();
          await write(
            '/etc/systemd/system/famic-cloudflared.service',
            cloudflaredUnit(liteHome(), user, bin),
          );
        }
        await write('/etc/systemd/system/famic-center.service', centerUnit(liteHome(), user));
        const backup = backupUnits(liteHome(), user);
        await write('/etc/systemd/system/famic-center-backup.service', backup.service);
        await write('/etc/systemd/system/famic-center-backup.timer', backup.timer);
        await root(['systemctl', 'daemon-reload']);
      },
    },
    {
      title: 'Back up the database before an update (pg_dump)',
      note: `into ${p.backups}; only when the version changes`,
      run: async () => {
        if (previous && previous !== (release as LiteRelease | null)?.version)
          await root(['systemctl', 'start', 'famic-center-backup.service']);
      },
    },
    {
      title: 'Start the center, rolling back if it does not answer within 30 s',
      note: `then the way in (Caddy and coturn, cloudflared, or nothing for Funnel); keeps the newest 3 releases in ${p.releases}`,
      run: async () => {
        await switchLite(
          p,
          (release as LiteRelease | null)?.version as string,
          () => root(['systemctl', 'restart', 'famic-center']),
          () => waitForHealth(`http://127.0.0.1:${LITE_PORT}`, 30, 1000),
        );
        const front = { caddy: ['caddy', 'coturn'], tunnel: ['famic-cloudflared'], funnel: [] }[
          c.reach
        ];
        await root([
          'systemctl',
          'enable',
          '-q',
          'postgresql',
          ...front,
          'famic-center',
          'famic-center-backup.timer',
        ]);
        if (front.length) await root(['systemctl', 'restart', ...front]);
        await root(['systemctl', 'start', 'famic-center-backup.timer']);
        pruneLite(p);
      },
    },
    {
      title: 'Check the live socket answers at the public address',
      note: `opens wss://${domain}/ws`,
      run: async () => {
        if ((await wsOpens(c.apiUrl)) !== true)
          throw new Error(
            `The live socket does not answer at ${c.apiUrl}. ${REACH_FIX[c.reach](domain, 'journalctl -u famic-cloudflared')}`,
          );
      },
    },
    ...inviteStep(c, () => values[SETUP_TOKEN] as string, log),
  ];
}

/** A lite center set up here before: its address from center.env. */
export function savedLite(): { domain: string; reach: Reach } | null {
  const file = litePaths(liteHome()).env;
  if (!existsSync(file)) return null;
  const have = readEnvFile(file);
  const domain = /^https:\/\/(.+)$/.exec(have.FAMIC_PUBLIC_URL ?? '')?.[1];
  return domain ? { domain, reach: (have.FAMIC_REACH ?? 'caddy') as Reach } : null;
}

import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { parseOptions } from '../args.util.ts';
import type { Context } from '../context.util.ts';
import { reserveOwnerInvite } from '../owner-invite.util.ts';
import { readEnvFile, resolveSecrets, saveRelay } from '../state.util.ts';
import { deploySteps, RETIRED_FUNCTIONS } from '../steps.util.ts';

const calls: string[][] = [];
let secretNames = '';
let functionSlugs: string[] = [];
vi.mock('node:child_process', async () => {
  const { EventEmitter } = await import('node:events');
  const stdout = (args: string[]) =>
    args[0] === 'secrets' && args[1] === 'list'
      ? secretNames
      : args[0] === 'functions' && args[1] === 'list'
        ? `Target: project x\n${JSON.stringify(functionSlugs.map((slug) => ({ slug, name: slug })))}`
        : '';
  return {
    spawnSync: (bin: string, args: string[]) => {
      calls.push([bin, ...args]);
      return { status: 0, stdout: stdout(args) };
    },
    spawn: (bin: string, args: string[]) => {
      calls.push([bin, ...args]);
      const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter() });
      setImmediate(() => {
        child.stdout.emit('data', stdout(args));
        child.emit('close', 0);
      });
      return child;
    },
  };
});

const REF = 'abcdefghijabcdefghij';
let keys: { public_jwk: { x: string; y: string } }[] = [];
const posts: string[] = [];
vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
  if (url.endsWith('/signing-keys')) {
    if (init.method === 'POST') {
      const { private_jwk } = JSON.parse(String(init.body));
      keys.push({ public_jwk: { x: private_jwk.x, y: private_jwk.y } });
      posts.push(url);
    }
    return Response.json({ keys });
  }
  if (url.endsWith('/config/auth')) {
    posts.push(`${init.method} ${url} ${init.body}`);
    return Response.json({});
  }
  if (url === `https://api.supabase.com/v1/projects/${REF}`)
    return Response.json({ region: 'us-east-2' });
  if (url.endsWith('/config/database/pooler'))
    return Response.json([
      { database_type: 'READ_REPLICA', db_user: 'x', db_host: 'replica', db_name: 'postgres' },
      {
        database_type: 'PRIMARY',
        db_user: `postgres.${REF}`,
        db_host: 'aws-0-us-east-2.pooler.supabase.com',
        db_name: 'postgres',
      },
    ]);
  if (url.endsWith('/health')) return Response.json({ ok: true });
  if (url.endsWith('/admin/api/v1/families')) {
    posts.push(url);
    return Response.json({
      familyId: 'f1',
      invite: { code: 'C0DE', link: 'https://famic.axonpack.dev/join?f=x&i=C0DE' },
    });
  }
  throw new Error(`unexpected ${url}`);
});

function context(): Context {
  const projectDir = mkdtempSync(join(tmpdir(), 'ffc-test-'));
  const pkgRoot = join(projectDir, 'supabase');
  mkdirSync(join(pkgRoot, 'functions', 'health'), { recursive: true });
  mkdirSync(join(pkgRoot, 'migrations'));
  writeFileSync(join(pkgRoot, 'config.jsonc'), '{}');
  writeFileSync(join(pkgRoot, 'functions', 'health', 'index.ts'), '');
  const staged = join(projectDir, 'staged');
  const centerUrl = `https://${REF}.supabase.co/functions/v1`;
  return {
    command: 'deploy',
    local: false,
    server: false,
    reach: 'caddy',
    ref: REF,
    name: 'Rahman family',
    uploads: 'on',
    cap: 25,
    dry: false,
    yes: false,
    pkgRoot,
    projectDir,
    functionNames: ['health'],
    buildScript: join(projectDir, 'no-build.ts'),
    apiUrl: `https://${REF}.supabase.co`,
    centerUrl,
    centerApi: `${centerUrl}/api`,
    cronUrl: `${centerUrl}/api`,
    staged,
    secretsFile: join(projectDir, `.hosted-${REF}.env`),
    serverDir: join(projectDir, 'server'),
    env: {},
  };
}

const run = async (c: Context, log: string[] = []) => {
  for (const s of deploySteps(c, (m) => log.push(m))) await s.run();
  return log;
};

beforeEach(() => {
  calls.length = 0;
  posts.length = 0;
  keys = [];
  secretNames = '';
  functionSlugs = [...RETIRED_FUNCTIONS, 'api', 'famic-center', 'invites'];
  process.env.SUPABASE_ACCESS_TOKEN = 'sbp_test';
});

describe('hosted deploy steps', () => {
  it('links, pushes, sets secrets, deploys and ends with the owner invite', () => {
    const titles = deploySteps(context()).map((s) => s.title);
    expect(titles[0]).toBe('Check the Supabase CLI');
    expect(titles.at(-1)).toContain('owner invite for "Rahman family"');
    const cmds = deploySteps(context()).flatMap((s) =>
      s.cmd ? [s.cmd.args.slice(0, 2).join(' ')] : [],
    );
    expect(cmds).toEqual([
      '--version',
      'link --project-ref',
      'db push',
      'secrets set',
      'functions deploy',
      'db query',
      'functions delete',
      'db query',
      'db query',
      'db query',
    ]);
    const deploy = deploySteps(context()).find((s) => s.cmd?.args[1] === 'deploy');
    expect(deploy?.cmd?.args).toEqual(
      expect.arrayContaining(['health', '--no-verify-jwt', '--use-api']),
    );
  });

  it('deletes the older one-path functions after the cron URL moves to api, and keeps the three it ships', async () => {
    const c = context();
    await run(c);
    const at = (pred: (a: string[]) => boolean) => calls.findIndex(pred);
    const vault = at((a) => a.some((x) => x.endsWith('vault.sql')));
    const deleted = calls.filter((a) => a[1] === 'functions' && a[2] === 'delete').map((a) => a[3]);
    expect(deleted).toEqual(RETIRED_FUNCTIONS);
    expect(deleted).toEqual(expect.arrayContaining(['internal', 'health', 'v1']));
    for (const kept of ['api', 'famic-center', 'invites']) expect(deleted).not.toContain(kept);
    expect(at((a) => a[2] === 'delete')).toBeGreaterThan(vault);
    // pg_cron's `<url>/internal/retention` reaches the router, not the deleted function.
    expect(c.cronUrl).toBe(`${c.centerUrl}/api`);
  });

  it('deletes only the older functions the project has, and none when it has none', async () => {
    functionSlugs = ['api', 'health', 'famic-center'];
    await run(context());
    const deleted = () => calls.filter((a) => a[2] === 'delete').map((a) => a[3]);
    expect(deleted()).toEqual(['health']);
    calls.length = 0;
    functionSlugs = ['api', 'famic-center', 'invites'];
    await run(context());
    expect(deleted()).toEqual([]);
  });

  it('a rerun reuses the keys, imports the realtime key once, and makes a new setup token', async () => {
    const c = context();
    const log = await run(c);
    const first = readEnvFile(c.secretsFile);
    expect(Object.keys(first).sort()).toEqual([
      'FAMIC_CENTER_KEY',
      'FAMIC_CRON_SECRET',
      'FAMIC_FUNCTION_REGION',
      'FAMIC_PUBLIC_URL',
      'FAMIC_REALTIME_JWK',
      'FAMIC_SETUP_TOKEN',
      'NODE_ENV',
      'TRUST_PROXY',
    ]);
    expect(first.FAMIC_PUBLIC_URL).toBe(c.centerUrl);
    expect(first.NODE_ENV).toBe('production');
    // A Supabase project sits behind Cloudflare, which sets the caller's address.
    expect(first.TRUST_PROXY).toBe('cloudflare');
    // The descriptor's `endpoints.region`, which devices send as `x-region`.
    expect(first.FAMIC_FUNCTION_REGION).toBe('us-east-2');
    expect(posts).toContain(
      `PATCH https://api.supabase.com/v1/projects/${REF}/config/auth {"disable_signup":true}`,
    );
    expect(posts.filter((u) => u.endsWith('/signing-keys'))).toHaveLength(1);
    expect(log.join('\n')).toContain('https://famic.axonpack.dev/join?f=x&i=C0DE');
    expect(log.join('\n')).not.toContain(first.FAMIC_SETUP_TOKEN);

    secretNames = Object.keys(first).join('\n');
    posts.length = 0;
    await run(c);
    const second = readEnvFile(c.secretsFile);
    for (const k of ['FAMIC_CENTER_KEY', 'FAMIC_REALTIME_JWK', 'FAMIC_CRON_SECRET'])
      expect(second[k]).toBe(first[k]);
    expect(second.FAMIC_SETUP_TOKEN).not.toBe(first.FAMIC_SETUP_TOKEN);
    expect(posts.filter((u) => u.endsWith('/signing-keys'))).toHaveLength(0);
    expect(calls.some((a) => a.some((x) => x.endsWith('vault.sql')))).toBe(true);
  });

  it('points the functions at the transaction pooler when it has the database password', async () => {
    const c = { ...context(), env: { SUPABASE_DB_PASSWORD: 'p@ss word' } };
    await run(c);
    const secrets = readEnvFile(c.secretsFile);
    expect(secrets.DATABASE_URL).toBe(
      `postgresql://postgres.${REF}:p%40ss%20word@aws-0-us-east-2.pooler.supabase.com:6543/postgres`,
    );
    expect(secrets.DATABASE_SSL).toBe('true');
  });
});

describe('options and state', () => {
  it('drops the FCM service account an older ffc stored, since the center no longer pushes', async () => {
    const c = context();
    await run(c);
    writeFileSync(
      c.secretsFile,
      `${readFileSync(c.secretsFile, 'utf8')}FCM_SERVICE_ACCOUNT={"private_key":"x"}\n`,
    );
    await run(c);
    expect(readEnvFile(c.secretsFile)).not.toHaveProperty('FCM_SERVICE_ACCOUNT');
  });

  it('keeps the call relay the wizard saved, and clears it on request', async () => {
    const c = context();
    saveRelay(c.secretsFile, { host: 'turn.example.com', secret: 'north-wind' });
    await run(c);
    expect(readEnvFile(c.secretsFile)).toMatchObject({
      FAMIC_TURN_HOST: 'turn.example.com',
      FAMIC_TURN_SECRET: 'north-wind',
      FAMIC_CENTER_KEY: expect.any(String),
    });
    saveRelay(c.secretsFile, null);
    await run(c);
    expect(readEnvFile(c.secretsFile)).not.toHaveProperty('FAMIC_TURN_HOST');
    expect(readEnvFile(c.secretsFile)).not.toHaveProperty('FAMIC_TURN_SECRET');
  });

  it('takes the family name, leaves it empty to be asked for, and refuses Famic', () => {
    expect(parseOptions(['deploy', '--local', '--name', ' Rahman family ']).name).toBe(
      'Rahman family',
    );
    expect(parseOptions(['deploy', '--local']).name).toBe('');
    expect(parseOptions(['deploy', '--local', '--api-url', 'https://m.ts.net']).apiUrl).toBe(
      'https://m.ts.net',
    );
    expect(() =>
      parseOptions(['deploy', '--project-ref', REF, '--api-url', 'https://m.ts.net']),
    ).toThrow(/--api-url/);
    for (const name of ['Famic', 'famic']) {
      expect(() => parseOptions(['deploy', '--local', '--name', name])).toThrow(/other than Famic/);
    }
  });
});

describe('resolveSecrets', () => {
  it('never re-makes a kept secret the project has, even with no local copy', () => {
    const values = resolveSecrets({ FAMIC_CENTER_KEY: '', FAMIC_CRON_SECRET: 'kept' }, 'https://c');
    expect(values).not.toHaveProperty('FAMIC_CENTER_KEY');
    expect(values.FAMIC_CRON_SECRET).toBe('kept');
    expect(values.FAMIC_REALTIME_JWK).toBeTruthy();
  });
});

describe('reserveOwnerInvite', () => {
  it('is null once the center has a family', async () => {
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 409 }));
    expect(await reserveOwnerInvite('https://c', 't', 'Home')).toBeNull();
  });
});

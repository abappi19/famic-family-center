import { spawn, spawnSync } from 'node:child_process';

export type Cmd = { args: string[]; note?: string };

export const q = (s: string) =>
  /^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replaceAll("'", `'\\''`)}'`;

export function show(cmd: Cmd, bin = 'supabase'): string {
  return `${bin} ${cmd.args.map(q).join(' ')}`;
}

/** The wizard turns this on: commands keep their output back and show it only when they fail. */
export const output = { quiet: false };

/**
 * Runs a command and resolves with its stdout. With the terminal attached unless quiet, so prompts
 * (the database password) work; `input` goes to its stdin instead.
 */
export function exec(
  bin: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  input?: string,
): Promise<string> {
  const quiet = output.quiet;
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      env,
      stdio: [
        input === undefined ? (quiet ? 'ignore' : 'inherit') : 'pipe',
        'pipe',
        quiet ? 'pipe' : 'inherit',
      ],
    });
    let out = '';
    let err = '';
    child.stdout?.on('data', (d) => {
      out += d;
      if (!quiet) process.stdout.write(d);
    });
    child.stderr?.on('data', (d) => (err += d));
    if (input !== undefined) child.stdin?.end(input);
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) return resolve(out);
      const shown = quiet ? `\n${out}${err}`.trimEnd() : '';
      reject(new Error(`${show({ args }, bin)} exited with ${code}${shown}`));
    });
  });
}

export const supabase = (cmd: Cmd, env: NodeJS.ProcessEnv) => exec('supabase', cmd.args, env);

/** Podman keeps its socket in a different place from Docker; point the Supabase CLI at it. */
export function localEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  if (!env.DOCKER_HOST) {
    const r = spawnSync(
      'podman',
      ['machine', 'inspect', '--format', '{{.ConnectionInfo.PodmanSocket.Path}}'],
      { encoding: 'utf8' },
    );
    if (r.status === 0 && r.stdout.trim()) {
      env.DOCKER_HOST = `unix://${r.stdout.trim()}`;
      env.BUILDX_BUILDER ??= 'default';
    }
  }
  return env;
}

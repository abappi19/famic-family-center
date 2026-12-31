import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, join } from 'node:path';

import type { litePaths } from './lite-files.util.ts';

type Paths = ReturnType<typeof litePaths>;

/** The fixed pointer to the newest lite release (release-lite.yml uploads it). */
export const LITE_JSON_URL =
  process.env.FFC_LITE_URL ??
  'https://github.com/abappi19/famic-family-center/releases/download/lite-latest/lite.json';

type LiteJson = {
  version: string;
  tag: string;
  assets: Record<string, { name: string; sha256: string } | undefined>;
};

export type LiteRelease = { version: string; url: string; sha256: string };

/** The newest lite release for this architecture: a plain download, no GitHub API call. */
export async function latestLite(
  arch: string,
  fetchFn: typeof fetch = fetch,
): Promise<LiteRelease> {
  const res = await fetchFn(LITE_JSON_URL);
  if (!res.ok) throw new Error(`Cannot read ${LITE_JSON_URL}: ${res.status}`);
  const json = (await res.json()) as LiteJson;
  const asset = json.assets[`linux-${arch}`];
  if (!asset) throw new Error(`Lite ${json.version} has no build for linux-${arch}.`);
  // …/download/lite-latest/lite.json → …/download/<tag>/<name>
  const url = new URL(`../${json.tag}/${asset.name}`, LITE_JSON_URL).href;
  return { version: json.version, url, sha256: asset.sha256 };
}

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

/** `releases/<version>/famic-center`, downloaded and checked against its sha256 (once). */
export async function downloadLite(p: Paths, r: LiteRelease, fetchFn: typeof fetch = fetch) {
  const file = join(p.releases, r.version, 'famic-center');
  if (existsSync(file) && sha256(readFileSync(file)) === r.sha256) return;
  const res = await fetchFn(r.url);
  if (!res.ok) throw new Error(`Downloading ${r.url} failed: ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (sha256(bytes) !== r.sha256)
    throw new Error(`${r.url} does not match its sha256. Nothing was changed; run this again.`);
  mkdirSync(join(p.releases, r.version), { recursive: true });
  writeFileSync(`${file}.part`, bytes, { mode: 0o755 });
  renameSync(`${file}.part`, file);
}

/** The version `current` points at, or null before the first install. */
export function currentLite(p: Paths): string | null {
  try {
    return basename(readlinkSync(p.current));
  } catch {
    return null;
  }
}

/** Points `current` at a release in one rename, so the service never sees it missing. */
function link(p: Paths, version: string) {
  const tmp = `${p.current}.next`;
  rmSync(tmp, { force: true });
  symlinkSync(join(p.releases, version), tmp);
  renameSync(tmp, p.current);
}

/**
 * Moves `current` to `version` and restarts the center. When it doesn't come up healthy, points
 * `current` back at the release that ran before, restarts that, and throws.
 */
export async function switchLite(
  p: Paths,
  version: string,
  restart: () => Promise<unknown>,
  healthy: () => Promise<boolean>,
) {
  const previous = currentLite(p);
  link(p, version);
  await restart();
  if (await healthy()) return;
  if (!previous || previous === version)
    throw new Error(
      `The lite center ${version} does not answer on /health. See: journalctl -u famic-center`,
    );
  link(p, previous);
  await restart();
  throw new Error(
    `The lite center ${version} did not answer on /health, so ${previous} runs again. See: journalctl -u famic-center`,
  );
}

/** Keeps the newest `keep` releases and the one running. */
export function pruneLite(p: Paths, keep = 3) {
  const running = currentLite(p);
  const all = readdirSync(p.releases)
    .map((name) => ({ name, at: statSync(join(p.releases, name)).mtimeMs }))
    .sort((a, b) => b.at - a.at);
  for (const { name } of all.slice(keep))
    if (name !== running) rmSync(join(p.releases, name), { recursive: true, force: true });
}

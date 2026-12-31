/** The parts of a GitHub release the update check reads. */
export type GithubRelease = {
  tag_name?: string;
  body?: string | null;
  html_url?: string;
  published_at?: string;
  draft?: boolean;
  prerelease?: boolean;
  /** `digest` is GitHub's own "sha256:<hex>" of the uploaded file. */
  assets?: { name: string; browser_download_url: string; size?: number; digest?: string | null }[];
};

/** What the in-app update needs: where the APK is, what it must hash to, and what changed. */
export type LatestApk = {
  version: string;
  url: string;
  size: number;
  sha256: string | null;
  notes: string | null;
  publishedAt: string | null;
};

/** The release workflow writes this line on a release that ships over the air and has no APK. */
const OTA_ONLY = 'OTA update, no new APK';

/**
 * The newest release that carries an APK. Drafts, prereleases and over-the-air releases are
 * skipped, so the APK prompt only appears when there is a build to install. Throws when there is none.
 */
export function pickApkRelease(releases: GithubRelease[]): LatestApk {
  for (const release of releases) {
    const apk = release.assets?.find((a) => a.name.endsWith('.apk'));
    if (release.draft || release.prerelease || !apk || release.body?.includes(OTA_ONLY)) continue;
    return {
      version: (release.tag_name ?? '').replace(/^v/, ''),
      url: apk.browser_download_url || release.html_url || '',
      size: apk.size ?? 0,
      sha256: apk.digest?.startsWith('sha256:') ? apk.digest.slice(7).toLowerCase() : null,
      notes: release.body ?? null,
      publishedAt: release.published_at ?? null,
    };
  }
  throw new Error('No release with an APK');
}

/** The `update.json` every APK release carries (version 1). Unknown fields are ignored. */
export type UpdateManifest = {
  schemaVersion: number;
  versionName: string;
  versionCode?: number;
  tag: string;
  /** The APK's file name on the release, never a URL. */
  apk: string;
  size: number;
  sha256: string;
  runtime?: string;
  minVersionCode?: number;
  publishedAt?: string;
  notes?: string;
  /** Only on an over-the-air release's copy: the newest OTA, beside the newest APK above. */
  ota?: { version: string; runtime: string; publishedAt?: string; notes?: string };
};

const MANIFEST_VERSION = 1;

/** The manifest as the app's APK description. Throws on a manifest it can't trust, so a chain moves on. */
export function manifestToApk(m: UpdateManifest, repo: string): LatestApk {
  if (m.schemaVersion > MANIFEST_VERSION)
    throw new Error(`update.json schema ${m.schemaVersion} is too new`);
  if (!/^[0-9a-f]{64}$/i.test(m.sha256 ?? '')) throw new Error('update.json has no valid sha256');
  if (!(m.size > 0)) throw new Error('update.json has no size');
  if (!m.apk || !m.tag || !m.versionName) throw new Error('update.json is incomplete');
  return {
    version: m.versionName,
    url: `https://github.com/${repo}/releases/download/${m.tag}/${m.apk}`,
    size: m.size,
    sha256: m.sha256.toLowerCase(),
    notes: m.notes ?? null,
    publishedAt: m.publishedAt ?? null,
  };
}

import type { AdminHealth, AdminMeta } from './admin-api.type';
import { PANEL_PROTOCOL } from './admin/add-center.util';
import { HttpError } from './admin/http.util';
import { DEFAULT_CENTER_NAME, isReservedName } from './reserved-name.util';

export type FailureKind =
  | 'offline'
  | 'unreachable'
  | 'timeout'
  | 'tls'
  | 'version'
  | 'signedOut'
  | 'server'
  | 'rateLimited'
  | 'centerOutdated'
  | 'unhealthy'
  | 'realtimeDown';

export type ProblemAction = 'retry' | 'sign-in' | 'update' | 'update-center' | 'view-health';

/** What a status bar says about one center. Data only: each UI draws it its own way. */
export type ConnectionProblem = {
  kind: FailureKind;
  title: string;
  detail: string;
  action: ProblemAction;
};

export type ConnectionFailure = {
  kind: FailureKind;
  at: number;
  /** The HTTP status, when the center answered. */
  status?: number;
  /** Seconds the center asked us to wait (429, 503). */
  retryAfter?: number;
  /** What the platform or the center said, for Copy details. */
  detail?: string;
  /** For `unhealthy`: how many checks fail, and how many warnings the center reports. */
  failing?: number;
  warnings?: number;
};

/**
 * "Rahman family center", the name as given when it already says center, or the host. No name,
 * "Famic" and the neutral default "Family center" say nothing about whose center it is: the host.
 */
export function centerLabel(name: string | null | undefined, apiUrl: string): string {
  const trimmed = name?.trim();
  if (
    trimmed &&
    !isReservedName(trimmed) &&
    trimmed.toLowerCase() !== DEFAULT_CENTER_NAME.toLowerCase()
  )
    // A center takes its family's name ("Rahman family"), so that reads "Rahman family center".
    return /\bcenter$/i.test(trimmed)
      ? trimmed
      : /\bfamily$/i.test(trimmed)
        ? `${trimmed} center`
        : `${trimmed} family center`;
  try {
    return new URL(apiUrl).host;
  } catch {
    return apiUrl;
  }
}

/** The center answered, but this status means it can't be used now. Other answers count as reached. */
export function failureFromStatus(
  status: number,
  retryAfter?: number,
  at = Date.now(),
): ConnectionFailure | null {
  const kind: FailureKind | null =
    status === 401
      ? 'signedOut'
      : status === 426
        ? 'version'
        : status === 429
          ? 'rateLimited'
          : status >= 500
            ? 'server'
            : null;
  if (!kind) return null;
  return { kind, at, status, ...(retryAfter !== undefined ? { retryAfter } : null) };
}

/**
 * A request that got no answer. `online` is the platform's own view where it has one (the browser's
 * `navigator.onLine`).
 */
// ponytail: on Android, React Native's fetch says "Network request failed" both with no internet
// and with the center down, so that is `unreachable`; read a network-state module if the
// difference ever matters.
export function failureFromError(
  error: unknown,
  online?: boolean,
  at = Date.now(),
): ConnectionFailure {
  const name = (error as { name?: string })?.name ?? '';
  const detail = error instanceof Error ? error.message : String(error);
  const kind: FailureKind =
    online === false
      ? 'offline'
      : name === 'TimeoutError' || name === 'AbortError' || /timed? ?out|timeout/i.test(detail)
        ? 'timeout'
        : /ssl|tls|certificate|handshake|trust anchor|CertPath/i.test(detail)
          ? 'tls'
          : /unable to resolve host|ENOTFOUND|internet connection appears to be offline/i.test(
                detail,
              )
            ? 'offline'
            : 'unreachable';
  return { kind, at, detail };
}

/** Whether this failure means the center can't be used, rather than one request being refused. */
export const isDownFailure = (failure: ConnectionFailure | null) =>
  !!failure &&
  (failure.kind === 'offline' ||
    failure.kind === 'unreachable' ||
    failure.kind === 'timeout' ||
    failure.kind === 'tls' ||
    // A tunnel or proxy in front of a center that isn't running answers with these.
    (failure.kind === 'server' &&
      [502, 503, 504, 521, 522, 523, 524, 530].includes(failure.status!)));

/** A few words for a status line, where `connectionProblem` says the whole thing once. */
export function failureLabel({ kind, status }: ConnectionFailure): string {
  switch (kind) {
    case 'offline':
      return 'no internet';
    case 'unreachable':
      return 'no answer';
    case 'timeout':
      return 'timed out';
    case 'tls':
      return 'secure connection failed';
    case 'version':
      return 'app update needed';
    case 'signedOut':
      return 'signed out';
    case 'server':
      return `server error ${status}`;
    case 'rateLimited':
      return 'too many requests';
    case 'centerOutdated':
      return 'center is older';
    case 'unhealthy':
      return 'checks failing';
    case 'realtimeDown':
      return 'live updates down';
  }
}

/** Errors and expired sessions are not the same weight: a bar can tint them differently. */
export const problemTone = (kind: FailureKind): 'error' | 'warning' =>
  kind === 'signedOut' ||
  kind === 'centerOutdated' ||
  kind === 'unhealthy' ||
  kind === 'realtimeDown'
    ? 'warning'
    : 'error';

/** The wait counts down from when the center asked, not from when the sheet was opened. */
function retryText({ retryAfter, at }: ConnectionFailure, now: number) {
  if (retryAfter === undefined) return 'It tries again shortly.';
  const left = retryAfter - (now - at) / 1000;
  if (left <= 0) return 'It can try again now.';
  return left < 60
    ? `It tries again in ${Math.ceil(left)} s.`
    : `It tries again in ${Math.ceil(left / 60)} min.`;
}

/** One line for a bar or a sheet. */
export const problemText = ({ title, detail }: ConnectionProblem) => `${title}. ${detail}`;

const plural = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`);

/**
 * The failure in plain words. `center` is the label from `centerLabel`; `client` says whether the
 * reader can update an app or only reload a page.
 */
export function connectionProblem(
  failure: ConnectionFailure,
  center: string,
  { now = Date.now(), client = 'app' }: { now?: number; client?: 'app' | 'web' } = {},
): ConnectionProblem {
  const cantConnect = `Can't connect to ${center}`;
  const { kind } = failure;
  switch (kind) {
    case 'offline':
      return {
        kind,
        title: cantConnect,
        detail: 'This device has no internet connection.',
        action: 'retry',
      };
    case 'unreachable':
      return {
        kind,
        title: cantConnect,
        detail: `${center} isn't answering. Check that it's running and that this device is online.`,
        action: 'retry',
      };
    case 'timeout':
      return {
        kind,
        title: cantConnect,
        detail: `${center} took too long to answer.`,
        action: 'retry',
      };
    case 'tls':
      return {
        kind,
        title: cantConnect,
        detail: `The secure connection to ${center} failed. Its certificate may be wrong or expired.`,
        action: 'retry',
      };
    case 'version':
      return {
        kind,
        title: `${center} needs a newer version of Famic`,
        detail:
          client === 'web' ? 'Reload this page to get it.' : 'Update the app to keep using it.',
        action: 'update',
      };
    case 'signedOut':
      return {
        kind,
        title: `Signed out of ${center}`,
        detail: 'Sign in again.',
        action: 'sign-in',
      };
    case 'server':
      return isDownFailure(failure)
        ? {
            kind,
            title: cantConnect,
            detail: `Something in front of ${center} answered (error ${failure.status}), but the center isn't running.`,
            action: 'retry',
          }
        : {
            kind,
            title: `${center} returned an error (${failure.status})`,
            detail: 'It had a problem on its side.',
            action: 'retry',
          };
    case 'rateLimited':
      return {
        kind,
        title: `${center} asked Famic to slow down`,
        detail: retryText(failure, now),
        action: 'retry',
      };
    case 'centerOutdated':
      return {
        kind,
        title: `${center} is older than this ${client === 'web' ? 'panel' : 'app'}`,
        detail: 'Update it from the command line.',
        action: 'update-center',
      };
    case 'unhealthy': {
      const { failing = 0, warnings = 0 } = failure;
      return {
        kind,
        title: failing
          ? `${center} is running, but ${failing === 1 ? '1 check is' : `${failing} checks are`} failing`
          : `${center} is running, but reports ${plural(warnings, 'a warning', 'warnings')}`,
        detail: 'Open its health page to see which.',
        action: 'view-health',
      };
    }
    case 'realtimeDown':
      return {
        kind,
        title: `Live updates from ${center} stopped`,
        detail: 'Famic reconnects on its own.',
        action: 'retry',
      };
  }
}

const HEALTH_CHECKS = [
  'database',
  'migrated',
  'realtime',
  'storage',
  'pushGateway',
  'registryMatches',
] as const;

export type CenterState = {
  name?: string | null;
  apiUrl: string;
  /** The first failing request for this center (meta, health or the page's own). */
  error?: unknown;
  /** Saved, but its session is missing or ran out. */
  signedOut?: boolean;
  meta?: AdminMeta;
  health?: AdminHealth;
};

/** Null when nothing is wrong. Only cases the requests can really tell apart get their own words. */
export function centerProblem(state: CenterState): ConnectionProblem | null {
  const label = centerLabel(state.name, state.apiUrl);
  const { error, meta, health } = state;
  const say = (failure: Omit<ConnectionFailure, 'at'>) =>
    connectionProblem({ ...failure, at: Date.now() }, label, { client: 'web' });

  if (error instanceof HttpError)
    return say(failureFromStatus(error.status) ?? { kind: 'server', status: error.status });
  if (error) return say(failureFromError(error, undefined));
  if (state.signedOut) return say({ kind: 'signedOut' });
  if (meta && meta.protocol.min > PANEL_PROTOCOL) return say({ kind: 'version' });
  if (meta && meta.protocol.max < PANEL_PROTOCOL) return say({ kind: 'centerOutdated' });
  if (health) {
    const failing = HEALTH_CHECKS.filter((key) => health[key] === false).length;
    if (failing || health.warnings.length)
      return say({ kind: 'unhealthy', failing, warnings: health.warnings.length });
  }
  return null;
}

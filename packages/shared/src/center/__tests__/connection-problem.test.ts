import { describe, expect, it } from 'vitest';

import type { AdminHealth, AdminMeta } from '../admin-api.type';
import { HttpError } from '../admin/http.util';
import {
  centerLabel,
  centerProblem,
  connectionProblem,
  failureFromError,
  failureFromStatus,
  failureLabel,
  isDownFailure,
  problemText,
  problemTone,
} from '../connection-problem.util';

const apiUrl = 'http://127.0.0.1:54321/functions/v1';
const meta: AdminMeta = {
  centerId: 'c_1',
  name: 'Rahman',
  version: '1',
  protocol: { min: 1, max: 1 },
  capabilities: [],
  claimed: true,
};
const health: AdminHealth = {
  database: true,
  migrated: true,
  realtime: true,
  storage: null,
  pushGateway: null,
  registryMatches: null,
  clockSkewMs: 0,
  cronLastRunAt: null,
  warnings: [],
};
const at = (state: Partial<Parameters<typeof centerProblem>[0]>) =>
  centerProblem({ name: 'Rahman', apiUrl, ...state });
const say = (failure: Parameters<typeof connectionProblem>[0], now?: number) =>
  connectionProblem(failure, 'Home family center', { now });

describe('centerLabel', () => {
  it('adds "family center" to a bare name, keeps one that says center, and falls back to the host', () => {
    expect(centerLabel('Rahman', apiUrl)).toBe('Rahman family center');
    expect(centerLabel('Mock family center', apiUrl)).toBe('Mock family center');
    expect(centerLabel('Rahman family', apiUrl)).toBe('Rahman family center');
    expect(centerLabel('', apiUrl)).toBe('127.0.0.1:54321');
    expect(centerLabel(null, apiUrl)).toBe('127.0.0.1:54321');
  });

  it('never reads "Famic family center": Famic and the unnamed default fall back to the host', () => {
    for (const name of ['Famic', ' famic ', 'Family center'])
      expect(centerLabel(name, apiUrl)).toBe('127.0.0.1:54321');
  });
});

describe('failureFromStatus', () => {
  it('maps the statuses that mean the center cannot be used, and nothing else', () => {
    expect(failureFromStatus(401, undefined, 1)).toEqual({ kind: 'signedOut', at: 1, status: 401 });
    expect(failureFromStatus(426, undefined, 1)?.kind).toBe('version');
    expect(failureFromStatus(429, 30, 1)).toEqual({
      kind: 'rateLimited',
      at: 1,
      status: 429,
      retryAfter: 30,
    });
    expect(failureFromStatus(503, undefined, 1)?.kind).toBe('server');
    expect(failureFromStatus(200)).toBeNull();
    expect(failureFromStatus(404)).toBeNull();
    expect(failureFromStatus(409)).toBeNull();
  });
});

describe('failureFromError', () => {
  it('tells apart offline, timeout, tls and no answer', () => {
    expect(failureFromError(new TypeError('Failed to fetch'), false).kind).toBe('offline');
    expect(failureFromError(Object.assign(new Error('x'), { name: 'TimeoutError' })).kind).toBe(
      'timeout',
    );
    expect(failureFromError(new Error('signal timed out')).kind).toBe('timeout');
    expect(failureFromError(new Error('SSL handshake aborted')).kind).toBe('tls');
    expect(failureFromError(new Error('Unable to resolve host "a.b"')).kind).toBe('offline');
    expect(failureFromError(new TypeError('Network request failed'), true).kind).toBe(
      'unreachable',
    );
  });
});

describe('isDownFailure', () => {
  it('is true for no answer and for a tunnel in front of a stopped center', () => {
    expect(isDownFailure(failureFromError(new Error('Network request failed')))).toBe(true);
    expect(isDownFailure(failureFromStatus(502))).toBe(true);
    expect(isDownFailure(failureFromStatus(530))).toBe(true);
    expect(isDownFailure(failureFromStatus(500))).toBe(false);
    expect(isDownFailure(failureFromStatus(429))).toBe(false);
    expect(isDownFailure(failureFromStatus(401))).toBe(false);
    expect(isDownFailure(null)).toBe(false);
  });
});

describe('failureLabel', () => {
  it('is a few words', () => {
    expect(failureLabel(failureFromStatus(502)!)).toBe('server error 502');
    expect(failureLabel(failureFromError(new Error('x'), false))).toBe('no internet');
  });
});

describe('connectionProblem', () => {
  it('names the center for every kind that stops the connection', () => {
    for (const failure of [
      failureFromError(new Error('x'), false),
      failureFromError(new Error('Network request failed')),
      failureFromError(new Error('timeout')),
      failureFromError(new Error('SSL error')),
      failureFromStatus(530)!,
    ]) {
      const problem = say(failure);
      expect(problem.title).toBe("Can't connect to Home family center");
      expect(problem.action).toBe('retry');
    }
    expect(say(failureFromError(new Error('timeout'))).detail).toBe(
      'Home family center took too long to answer.',
    );
  });
  it('counts a rate limit down from when the center asked', () => {
    const limited = failureFromStatus(429, 90, 0)!;
    expect(say(limited, 0).detail).toContain('in 2 min');
    expect(say(limited, 60_000).detail).toContain('in 30 s');
    expect(say(limited, 120_000).detail).toContain('try again now');
  });
  it('says a plain 5xx with its status, and a 401 or 426 with the action to take', () => {
    expect(say(failureFromStatus(500)!)).toEqual({
      kind: 'server',
      title: 'Home family center returned an error (500)',
      detail: 'It had a problem on its side.',
      action: 'retry',
    });
    expect(say(failureFromStatus(401)!).action).toBe('sign-in');
    expect(say(failureFromStatus(426)!).action).toBe('update');
    expect(connectionProblem(failureFromStatus(426)!, 'Home', { client: 'web' }).detail).toBe(
      'Reload this page to get it.',
    );
  });
  it('covers a failing health check and live updates going down', () => {
    expect(say({ kind: 'unhealthy', at: 0, failing: 1 }).action).toBe('view-health');
    expect(say({ kind: 'realtimeDown', at: 0 })).toMatchObject({
      kind: 'realtimeDown',
      action: 'retry',
    });
  });
  it('tints sign-in, old centers and health as warnings, and the rest as errors', () => {
    expect(problemTone('signedOut')).toBe('warning');
    expect(problemTone('unhealthy')).toBe('warning');
    expect(problemTone('timeout')).toBe('error');
    expect(problemTone('version')).toBe('error');
  });
});

describe('centerProblem', () => {
  it('is null when all is well, and "Not used" checks are not failures', () => {
    expect(at({ meta, health })).toBeNull();
  });
  it('names an unreachable center', () => {
    expect(at({ error: new TypeError('Failed to fetch') })).toMatchObject({
      kind: 'unreachable',
      title: "Can't connect to Rahman family center",
      action: 'retry',
    });
  });
  it('sends a 401 or a missing session to sign in', () => {
    expect(at({ error: new HttpError(401, 'x') })?.action).toBe('sign-in');
    expect(problemText(at({ signedOut: true })!)).toBe(
      'Signed out of Rahman family center. Sign in again.',
    );
  });
  it('asks for a reload on 426 or a center that needs a newer panel', () => {
    expect(at({ error: new HttpError(426, 'x') })?.action).toBe('update');
    expect(at({ meta: { ...meta, protocol: { min: 2, max: 2 } } })?.action).toBe('update');
  });
  it('points an older center at the update command', () => {
    expect(at({ meta: { ...meta, protocol: { min: 0, max: 0 } } })?.action).toBe('update-center');
  });
  it('reports other HTTP errors with their status', () => {
    expect(at({ error: new HttpError(404, 'x') })?.title).toBe(
      'Rahman family center returned an error (404)',
    );
  });
  it('counts failing health checks, then warnings', () => {
    expect(at({ health: { ...health, database: false, realtime: false } })?.title).toBe(
      'Rahman family center is running, but 2 checks are failing',
    );
    expect(at({ health: { ...health, warnings: ['Clock is off'] } })?.title).toBe(
      'Rahman family center is running, but reports a warning',
    );
  });
});

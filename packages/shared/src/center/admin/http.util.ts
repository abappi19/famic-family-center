/** One fetch for both APIs. Failures throw, because TanStack Query turns a throw into `error`. */
export async function http<T>(
  url: string,
  {
    method = 'GET',
    body,
    headers,
  }: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
): Promise<T> {
  const response = await fetch(url, {
    method,
    signal: AbortSignal.timeout(15_000),
    headers: {
      ...(body === undefined ? null : { 'content-type': 'application/json' }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let parsed: { error?: string } = {};
  try {
    if (text) parsed = JSON.parse(text);
  } catch {
    // Not JSON (a proxy's error page): the status decides.
  }
  if (!response.ok)
    throw new HttpError(response.status, parsed.error ?? `Request failed (${response.status})`);
  return parsed as T;
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

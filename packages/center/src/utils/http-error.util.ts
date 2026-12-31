/**
 * An HTTP error a service throws without importing a web framework, so a bundle of one service
 * stays small. `app.ts` `onError` answers it with its status and body, exactly as Elysia answers a
 * thrown `status(...)`.
 */
export class HttpError<T = unknown> extends Error {
  constructor(
    readonly status: number,
    readonly body: T,
  ) {
    super(`HTTP ${status}`);
  }
}

/** Same call shape as Elysia's `status`, so a service only swaps its import. */
export const status = <T>(code: number, body: T) => new HttpError(code, body);

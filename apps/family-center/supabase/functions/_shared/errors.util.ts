import { type TSchema } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';
import { DrizzleQueryError } from 'drizzle-orm';
import { ValidationError } from 'elysia/error';

import { HttpError } from '@famic/center/utils/http-error.util';

/** `onError` in app.ts: the status and body for anything a hook or route threw. */
export function mapError(
  error: unknown,
  request: Request,
  path: string,
): { status: number; body: unknown } {
  if (error instanceof HttpError) return { status: error.status, body: error.body };
  if (error instanceof ValidationError) return { status: 400, body: { error: error.message } };
  const cause = error instanceof DrizzleQueryError ? error.cause : error;
  const { message, code } = (cause ?? {}) as { message?: string; code?: string };
  if (code === '22P02') return { status: 400, body: { error: 'That id is not valid' } };
  console.error(`${request.method} ${path}`, code ?? 'UNKNOWN', message);
  return { status: 500, body: { error: 'Something went wrong' } };
}

/** Elysia's validation and its 400 body, from `ValidationError` alone, not the framework. */
export function validate<S extends TSchema>(
  on: 'body' | 'query' | 'params',
  schema: S | undefined,
  value: unknown,
) {
  if (!schema) return value;
  if (on === 'query') value = Value.Convert(schema, value);
  if (!Value.Check(schema, value)) throw new ValidationError(on, schema, value);
  return Value.Clean(schema, value);
}

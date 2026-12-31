import { Type, type TSchema } from '@sinclair/typebox';
// Elysia's string formats (`uuid`, `date`, `date-time`, ...), registered with TypeBox, so a schema
// checks the same under Elysia and in the Edge Functions.
// oxlint-disable-next-line import/no-unassigned-import
import 'elysia/type-system/format';

/**
 * TypeBox's builder, which Elysia's `t` extends. Schema files import it from here, so the formats
 * above are always registered where a schema is used.
 */
export { Type as t };

/** Elysia's `t.Nullable`. */
export const nullable = <T extends TSchema>(schema: T) => Type.Union([schema, Type.Null()]);

/** A uuid string, as `t.String({ format: 'uuid' })`. */
export const uuid = () => Type.String({ format: 'uuid' });

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

/** Up to `max` uuids, comma-separated, as a query string carries a list. */
export const uuidList = (max: number) =>
  Type.String({ pattern: `^${UUID}(,${UUID}){0,${max - 1}}$` });

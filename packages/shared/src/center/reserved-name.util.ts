/** A family or center is never called "Famic": that is the app, and it made the two confusing. */
export const RESERVED_NAME_MESSAGE =
  'Pick a name other than Famic. Famic is the app, not your family.';

/** A schema `pattern` that fails for "Famic" in any case. */
export const NOT_RESERVED_NAME_PATTERN = '^(?!\\s*[Ff][Aa][Mm][Ii][Cc]\\s*$)';

/** What an unnamed center is called until its family gives it a name. */
export const DEFAULT_CENTER_NAME = 'Family center';

export const isReservedName = (name: string) => name.trim().toLowerCase() === 'famic';

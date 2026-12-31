export const isString = (value: unknown, max = 200): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= max;

export const isOptionalNumber = (value: unknown) =>
  value === undefined || (Number.isFinite(value) && (value as number) >= 0);

export const isOptionalString = (value: unknown, max: number) =>
  value === undefined || isString(value, max);

export const isStringList = (value: unknown, max: number): value is string[] =>
  Array.isArray(value) && value.length <= max && value.every((item) => isString(item, 200));

export const isCoordinates = (value: Record<string, unknown>) =>
  typeof value.lat === 'number' &&
  value.lat >= -90 &&
  value.lat <= 90 &&
  typeof value.lng === 'number' &&
  value.lng >= -180 &&
  value.lng <= 180 &&
  isOptionalNumber(value.accuracy);

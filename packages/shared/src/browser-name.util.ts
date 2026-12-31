/**
 * The browser's everyday name from its user agent. Order matters: Edge and Opera also say
 * "Chrome", and Chrome also says "Safari".
 */
const BROWSERS: [RegExp, string][] = [
  [/Edg(e|A|iOS)?\//, 'Edge'],
  [/OPR\/|Opera/, 'Opera'],
  [/SamsungBrowser\//, 'Samsung Internet'],
  [/Firefox\/|FxiOS\//, 'Firefox'],
  [/Chrome\/|CriOS\//, 'Chrome'],
  [/Safari\//, 'Safari'],
];

export const browserName = (userAgent: string): string | null =>
  BROWSERS.find(([pattern]) => pattern.test(userAgent))?.[1] ?? null;

import type { Palette } from './palette.type';

const toKebab = (key: string) => key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/**
 * A palette as CSS custom properties (`--color-<token>`), so an HTML UI reads the same values as
 * the app. A token holding several colours becomes `--color-<token>-<index>`.
 */
export function paletteToCssVars(colors: Palette): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const [token, value] of Object.entries(colors)) {
    const name = `--color-${toKebab(token)}`;
    if (typeof value === 'string') vars[name] = value;
    else value.forEach((entry, index) => (vars[`${name}-${index}`] = entry));
  }
  return vars;
}

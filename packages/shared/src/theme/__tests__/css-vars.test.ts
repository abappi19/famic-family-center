import { describe, expect, it } from 'vitest';

import { APP_SEEDS } from '../app-seeds.const';
import { paletteToCssVars } from '../css-vars.util';
import { palette } from '../palette.util';

describe('paletteToCssVars', () => {
  it('gives every token of both app themes a variable', () => {
    for (const seed of Object.values(APP_SEEDS)) {
      const colors = palette(seed);
      const vars = paletteToCssVars(colors);
      expect(vars['--color-accent']).toBe(colors.accent);
      expect(vars['--color-surface-alt']).toBe(colors.surfaceAlt);
      expect(vars['--color-accent-gradient-1']).toBe(colors.accentGradient[1]);
      expect(Object.values(vars).every((v) => typeof v === 'string' && v.length > 0)).toBe(true);
    }
  });
});

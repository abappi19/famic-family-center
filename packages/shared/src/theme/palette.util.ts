import { mix, readableOn, withAlpha } from './color.util';
import type { Palette, Scheme } from './palette.type';

/**
 * The decisions a theme actually makes. Everything else in `Palette` is a relationship to these and
 * is derived in `palette()`.
 *
 * Anything optional is an override for a theme whose own published palette has a better answer than
 * the derivation — Nord's aurora, Solarized's accents — and not a knob to reach for otherwise.
 */
export type Seed = {
  scheme: Scheme;
  background: string;
  surface: string;
  text: string;
  accent: string;
  /** Text on the accent. Light themes almost always want white; dark themes usually want their own background. */
  accentText: string;
  accentGradient: readonly [string, string];

  identity?: readonly string[];
  surfaceAlt?: string;
  border?: string;
  textSecondary?: string;
  success?: string;
  warning?: string;
  error?: string;
  info?: string;
  bubbleIn?: string;
  bubbleInText?: string;
  bubbleOut?: string;
  bubbleOutText?: string;
};

/** Hues that read as distinct people against a pale background. */
const LIGHT_IDENTITY = [
  '#E11D48',
  '#EA580C',
  '#D97706',
  '#16A34A',
  '#0D9488',
  '#0891B2',
  '#4F46E5',
  '#9333EA',
] as const;

/** The same wheel, lifted so it survives a dark background. */
const DARK_IDENTITY = [
  '#FB7185',
  '#FB923C',
  '#FBBF24',
  '#4ADE80',
  '#2DD4BF',
  '#38BDF8',
  '#818CF8',
  '#C084FC',
] as const;

const SEMANTIC = {
  light: { success: '#16A34A', warning: '#D97706', error: '#DC2626', info: '#0284C7' },
  dark: { success: '#22C55E', warning: '#F59E0B', error: '#EF4444', info: '#38BDF8' },
} as const;

/**
 * Builds a full palette from the handful of colours that actually distinguish one theme from
 * another.
 *
 * **Every derivation is a mix toward `text` or toward `background`,** which is what makes it work on
 * a pale theme and a dark one without a branch: moving toward the text always raises contrast, and
 * moving toward the background always lowers it, whichever way round those two happen to be. The one
 * exception is `surfaceSunken`, because a well has to go *away* from the text and on a dark theme
 * that means toward black rather than toward the background it is already nearly equal to.
 */
export function palette(seed: Seed): Palette {
  const { scheme, background, surface, text, accent, accentText } = seed;
  const dark = scheme === 'dark';
  const semantic = SEMANTIC[scheme];

  const surfaceAlt = seed.surfaceAlt ?? mix(surface, text, 0.07);

  return {
    background,
    surface,
    surfaceAlt,
    surfaceSunken: dark ? mix(background, '#000000', 0.45) : mix(background, text, 0.06),
    surfaceTint: mix(background, accent, 0.1),
    border: seed.border ?? mix(surface, text, 0.14),
    borderStrong: mix(surface, text, 0.28),
    overlay: withAlpha('#000000', dark ? 0.6 : 0.4),

    text,
    // Checked against the lighter-or-darker of the two surfaces it sits on most, so captions stay
    // at WCAG AA (4.5:1) in every generated theme.
    textSecondary: readableOn(seed.textSecondary ?? mix(text, background, 0.38), surfaceAlt),
    textInverse: background,

    accent,
    accentText: readableOn(accentText, accent),
    accentSoft: mix(accent, background, 0.86),
    accentStrong: mix(accent, text, 0.22),
    accentMuted: mix(accent, background, 0.45),
    accentGradient: seed.accentGradient,

    ...semantic,
    error: readableOn(semantic.error, surfaceAlt),
    success: readableOn(semantic.success, surfaceAlt),

    unread: accent,
    identity: seed.identity ?? (dark ? DARK_IDENTITY : LIGHT_IDENTITY),

    bubbleOut: seed.bubbleOut ?? accent,
    bubbleOutText: readableOn(seed.bubbleOutText ?? accentText, seed.bubbleOut ?? accent),
    bubbleIn: seed.bubbleIn ?? surfaceAlt,
    bubbleInText: seed.bubbleInText ?? text,

    shadow: dark ? withAlpha('#000000', 0.5) : withAlpha(mix(text, '#000000', 0.4), 0.12),
  };
}

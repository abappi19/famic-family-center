import type { Seed } from './palette.util';

/**
 * The app has exactly two themes, and every other choice in the app is made relative to them.
 *
 * **Two, not twenty-five.** A per-conversation theme has to answer "is this screen light or dark"
 * before it can answer anything else — the status bar, the keyboard and every `Appearance`-driven
 * native view read that one bit. Letting the app itself be Dracula would make that bit a property of
 * a palette somebody picked for a chat, and there would be no such thing as the app's own mode for a
 * chat theme to follow.
 */
export const APP_SEEDS = {
  light: {
    label: 'Light',
    scheme: 'light',
    background: '#F7F9FB',
    surface: '#FFFFFF',
    surfaceAlt: '#ECF1F5',
    text: '#17222B',
    // The previous app's slate blue (hsl 206 22% 59%) is too pale to carry white text or to read as
    // text on paper (about 2.9:1), so the light theme keeps its hue and goes darker until white
    // clears 4.5:1 on both stops. The gradient leans toward the lavender that app put on its accent.
    accent: '#476A85',
    accentText: '#FFFFFF',
    accentGradient: ['#4A6E8A', '#505C95'],
  },
  dark: {
    label: 'Dark',
    scheme: 'dark',
    background: '#141A1F',
    surface: '#1B232A',
    surfaceAlt: '#242E36',
    text: '#E6EDF2',
    // The same slate blue lifted until it reads as text on the dark background, with the background
    // itself as the ink on top of it.
    accent: '#8DB2CE',
    accentText: '#141A1F',
    accentGradient: ['#8DB2CE', '#A3AADB'],
  },
} satisfies Record<string, { label: string } & Seed>;

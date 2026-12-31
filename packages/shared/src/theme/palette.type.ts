/**
 * Every colour the app is allowed to use. A screen never names a hex value; it names a token here
 * and reaches it through `makeThemedStyles` so the value can change with the active theme.
 *
 * Adding a token means every palette gains it at once, because palettes are built by `palette()`
 * below rather than written out — which is the only reason there can be twenty-five of them.
 */
export type Palette = {
  /** The screen itself. */
  background: string;
  /** A card, sheet or row raised off the background. */
  surface: string;
  /** A quieter raised fill — input rows, chips, the composer. */
  surfaceAlt: string;
  /**
   * A well *below* the background, for a section that groups rows rather than raising one.
   *
   * The three surfaces are a depth order, not three greys to pick from: `sunken` < `background` <
   * `surface` < `surfaceAlt`. A screen that uses two of them adjacent reads as layered; one that
   * picks them by eye reads as a rendering bug.
   */
  surfaceSunken: string;
  /** A surface carrying a trace of the accent, for the one card on a screen that is *ours*. */
  surfaceTint: string;
  /** Hairline separators and input borders. */
  border: string;
  /** A border that has to be seen — a focused field, a selected card, a divider between sections. */
  borderStrong: string;
  /** Scrim behind a modal or sheet. */
  overlay: string;

  text: string;
  textSecondary: string;
  /** Text placed on `accent`, `bubbleOut` or any other saturated fill. */
  textInverse: string;

  accent: string;
  accentText: string;
  /** A tint of the accent, for selected rows and quiet emphasis. */
  accentSoft: string;
  /**
   * Deeper than `accent`. The pressed state of an accent fill, and any badge that has to win
   * attention against one.
   */
  accentStrong: string;
  /**
   * Between `accentSoft` and `accent`. Borders and secondary fills that should read as accent
   * without competing with the accent itself.
   *
   * **Not a text colour.** It is mixed toward the background by construction, so it fails contrast
   * against that background at body size in every palette here.
   */
  accentMuted: string;
  /**
   * The two stops of a theme's one gradient, start to end.
   *
   * One gradient, used for everything that is *you* or *ours* — the send button, your own bubbles,
   * the assistant's mark. A second gradient elsewhere would make the first one decoration rather
   * than meaning. `accentText` is legible on both stops in every palette here.
   */
  accentGradient: readonly [string, string];

  success: string;
  warning: string;
  error: string;
  info: string;

  /** The dot and tint on a conversation with something waiting in it. */
  unread: string;

  /**
   * Eight hues a person or a thread can be given, in a fixed order.
   *
   * Per theme rather than global: a ramp tuned against white is muddy on Nord and glaring on Mocha.
   * Assignment is `identityColor`'s job — nothing reads these by index directly, because an index
   * means "the third hue" and never "Nila".
   */
  identity: readonly string[];

  /** A message this device sent. */
  bubbleOut: string;
  bubbleOutText: string;
  /** A message somebody else sent. */
  bubbleIn: string;
  bubbleInText: string;

  shadow: string;
};

export type Scheme = 'light' | 'dark';

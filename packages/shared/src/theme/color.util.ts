/**
 * A palette colour at a given opacity.
 *
 * **Tints are derived, not stored.** A soft variant of all eight identity hues across all six
 * themes would be ninety-six hand-tuned values, and a translucent colour composites correctly over
 * whatever surface it happens to land on — which a baked tint only does over the one surface it was
 * mixed against. An avatar ring sits over a photo, a card and a pressed row in the same screen.
 *
 * Hex in, `rgba()` out. Anything already functional — `overlay` and `shadow` are `rgba()` — comes
 * back untouched: those are scrims that carry their own opacity, and re-alphaing one is always a
 * mistake rather than an effect.
 */
export function withAlpha(color: string, alpha: number): string {
  if (!color.startsWith('#')) return color;

  const hex = color.slice(1);
  // `#abc` and `#aabbcc` are both current in hand-written palettes; a trailing alpha pair is
  // dropped rather than multiplied, because the argument is the opacity being asked for.
  const full =
    hex.length === 3
      ? hex
          .split('')
          .map((channel) => channel + channel)
          .join('')
      : hex.slice(0, 6);

  const value = Number.parseInt(full, 16);
  if (Number.isNaN(value)) return color;

  const r = (value >> 16) & 0xff;
  const g = (value >> 8) & 0xff;
  const b = value & 0xff;

  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Channels of a `#rgb` or `#rrggbb` hex, or null for anything else. */
function channels(color: string): [number, number, number] | null {
  if (!color.startsWith('#')) return null;

  const hex = color.slice(1);
  const full =
    hex.length === 3
      ? hex
          .split('')
          .map((channel) => channel + channel)
          .join('')
      : hex.slice(0, 6);

  const value = Number.parseInt(full, 16);
  if (Number.isNaN(value)) return null;

  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
}

/**
 * `from` moved `amount` of the way toward `to`, as an opaque hex.
 *
 * **This is what makes a palette a handful of decisions rather than thirty values.** A theme is
 * really a background, a surface, a text colour and an accent; the borders, the sunken well, the
 * soft accent and the secondary text are all *relationships* to those, and stating them as
 * relationships means they cannot drift apart when one of them is adjusted. Twenty-five themes
 * hand-tuned token by token is six hundred numbers, and the wrong one is invisible until somebody
 * opens that one theme.
 *
 * Opaque rather than translucent, unlike `withAlpha`: these are fills that other things sit on, and
 * a border that lets the background through is a border that changes with what is behind it.
 */
export function mix(from: string, to: string, amount: number): string {
  const a = channels(from);
  const b = channels(to);
  if (!a || !b) return from;

  const t = Math.min(1, Math.max(0, amount));
  const blend = (index: number) => Math.round(a[index]! + (b[index]! - a[index]!) * t);

  return `#${[blend(0), blend(1), blend(2)]
    .map((channel) => channel.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()}`;
}

/** WCAG relative luminance of an opaque colour, 0 (black) to 1 (white). */
function luminance(color: string): number {
  const rgb = channels(color);
  if (!rgb) return 0;
  const [r, g, b] = rgb.map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/** WCAG contrast ratio between two opaque colours, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/**
 * `color`, pushed toward black or white just far enough to reach `ratio` against `background`.
 * Text that already passes comes back unchanged, so a theme keeps its own hue wherever it can. The
 * nearer extreme is tried first; a mid-tone background that white cannot clear gets dark text.
 */
export function readableOn(color: string, background: string, ratio = 4.5): string {
  const light = luminance(background) > 0.5;
  for (const target of light ? ['#000000', '#FFFFFF'] : ['#FFFFFF', '#000000']) {
    for (let step = 0; step <= 20; step += 1) {
      const candidate = mix(color, target, step / 20);
      if (contrast(candidate, background) >= ratio) return candidate;
    }
  }
  return contrast('#000000', background) > contrast('#FFFFFF', background) ? '#000000' : '#FFFFFF';
}

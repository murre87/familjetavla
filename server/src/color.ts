/**
 * Person colours are pastels picked to be recognised at a glance. As text on a light card
 * they land at 1.4–2.2:1, far under WCAG AA's 4.5:1, so anywhere a person's colour is used
 * for text (or an icon glyph) it goes through here first: the same hue, darkened or
 * lightened just enough to read against that theme's card. In the dark themes the pastels
 * already pass and come back unchanged, so recognition is kept where it already worked.
 *
 * The backgrounds below are the flat themes' hardest surfaces for text
 * (tokens.css): the light background #eaf0f5 (cards are whiter, so text that
 * passes here passes on a card too; e-ink is white) and the dark soft
 * surface #1b2a3d (cards are darker; mirror is pure black, where the dark
 * variant only reads better).
 */
export const LIGHT_CARD = "#eaf0f5";
export const DARK_CARD = "#1b2a3d";
export const AA_TEXT = 4.5;

type Rgb = [number, number, number];

/** "#rgb" / "#rrggbb" → [r, g, b] in 0–1, or null for anything else (var(--…), named …). */
export function parseHex(color: string): Rgb | null {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  if (!m) return null;
  const hex = m[1]!.length === 3 ? [...m[1]!].map((c) => c + c).join("") : m[1]!;
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as Rgb;
}

const toHex = ([r, g, b]: Rgb) =>
  "#" + [r, g, b].map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, "0")).join("");

/** WCAG relative luminance. */
export function luminance([r, g, b]: Rgb): number {
  const f = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

/** WCAG contrast ratio between two hex colours (1–21); NaN if either is not hex. */
export function contrastRatio(a: string, b: string): number {
  const [ca, cb] = [parseHex(a), parseHex(b)];
  if (!ca || !cb) return NaN;
  const [la, lb] = [luminance(ca), luminance(cb)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function toHsl([r, g, b]: Rgb): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? ((g - b) / d + (g < b ? 6 : 0)) / 6 : max === g ? ((b - r) / d + 2) / 6 : ((r - g) / d + 4) / 6;
  return [h, s, l];
}

function fromHsl([h, s, l]: [number, number, number]): Rgb {
  if (s === 0) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t: number) => {
    const x = ((t % 1) + 1) % 1;
    return x < 1 / 6 ? p + (q - p) * 6 * x : x < 1 / 2 ? q : x < 2 / 3 ? p + (q - p) * (2 / 3 - x) * 6 : p;
  };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
}

/**
 * `color` adjusted in lightness only (hue and saturation kept) until it reaches `target`
 * contrast against `bg`. Already-readable colours are returned as-is; non-hex colours
 * (CSS variables) pass through untouched, since the theme already owns those.
 */
export function readableVariant(color: string, bg: string, target = AA_TEXT): string {
  const rgb = parseHex(color);
  const bgRgb = parseHex(bg);
  if (!rgb || !bgRgb) return color;
  if (contrastRatio(color, bg) >= target) return toHex(rgb);
  const [h, s, l0] = toHsl(rgb);
  // Move away from the background: darken on a light card, lighten on a dark one.
  // (Decided by the card alone: a white person colour on a light card must darken,
  // even though it starts out lighter than the card.)
  const end = luminance(bgRgb) > 0.18 ? 0 : 1;
  let lo = l0; // known to fail (or the start)
  let hi = end; // black/white always passes against a card this light/dark
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (contrastRatio(toHex(fromHsl([h, s, mid])), bg) >= target) hi = mid;
    else lo = mid;
  }
  return toHex(fromHsl([h, s, hi]));
}

/** Text colour to put on top of a person's colour (the avatar initial): dark or white, whichever reads. */
export function readableOn(color: string): string {
  if (!parseHex(color)) return "#0f1330";
  return contrastRatio("#0f1330", color) >= contrastRatio("#ffffff", color) ? "#0f1330" : "#ffffff";
}

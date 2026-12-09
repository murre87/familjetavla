import type { CSSProperties } from "react";
import { DARK_CARD, LIGHT_CARD, parseHex, readableVariant } from "../../server/src/color";

export { readableOn } from "../../server/src/color";

/**
 * Inline style for text/icon in a person's colour: sets --pt-light/--pt-dark, and the
 * `.person-text` class in styles.css picks the one for the active theme. A single colour
 * cannot reach 4.5:1 against both a near-white and a near-black card, hence two variants.
 * The contrast maths itself lives in server/src/color.ts (shared, and tested there with
 * the server's vitest) – this file is only the React/CSS-variable glue.
 */
export function personTextStyle(color: string, target?: number): CSSProperties {
  if (!parseHex(color)) return { color };
  return {
    "--pt-light": readableVariant(color, LIGHT_CARD, target),
    "--pt-dark": readableVariant(color, DARK_CARD, target),
  } as CSSProperties;
}

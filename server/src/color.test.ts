import { describe, expect, it } from "vitest";
import { AA_TEXT, DARK_CARD, LIGHT_CARD, contrastRatio, parseHex, readableOn, readableVariant } from "./color.js";

// The palette a person colour is picked from in the setup guide (web/src/setup/parts.tsx).
const PALETTE = ["#c79bff", "#5ab8ff", "#f5c84b", "#ff8fa3", "#34e0a1", "#ff9f5a", "#7dd3fc", "#a3e635"];
// Every theme's card, as a solid approximation: light, e-ink, dark, mirror.
const CARDS = [LIGHT_CARD, "#ffffff", DARK_CARD, "#000000"];

describe("person colour as text", () => {
  it("the raw pastels fail AA on a light card (the finding)", () => {
    for (const c of PALETTE) expect(contrastRatio(c, LIGHT_CARD)).toBeLessThan(AA_TEXT);
  });

  it("the light variant reaches AA on light and e-ink cards, for every palette colour", () => {
    for (const c of PALETTE) {
      const v = readableVariant(c, LIGHT_CARD);
      expect(contrastRatio(v, LIGHT_CARD), `${c} -> ${v}`).toBeGreaterThanOrEqual(AA_TEXT);
      expect(contrastRatio(v, "#ffffff"), `${c} -> ${v} on e-ink`).toBeGreaterThanOrEqual(AA_TEXT);
    }
  });

  it("the dark variant reaches AA on dark and mirror cards, unchanged where it already passed", () => {
    for (const c of PALETTE) {
      const v = readableVariant(c, DARK_CARD);
      expect(contrastRatio(v, DARK_CARD), `${c} -> ${v}`).toBeGreaterThanOrEqual(AA_TEXT);
      expect(contrastRatio(v, "#000000"), `${c} -> ${v} on mirror`).toBeGreaterThanOrEqual(AA_TEXT);
      // Pastels already read on a dark card: keep the exact colour people recognise.
      expect(v).toBe(c);
    }
  });

  it("holds for arbitrary colours a config could contain, not just the palette", () => {
    const odd = ["#ffffff", "#000000", "#808080", "#123456", "#fedcba", "#00f", "#f00", "#0f0"];
    for (const c of odd)
      for (const card of CARDS) {
        const v = readableVariant(c, card === "#000000" || card === DARK_CARD ? DARK_CARD : LIGHT_CARD);
        expect(contrastRatio(v, card), `${c} -> ${v} on ${card}`).toBeGreaterThanOrEqual(AA_TEXT);
      }
  });

  it("keeps the hue while darkening (still recognisably that person's colour)", () => {
    // Yellow darkened for a light card is a brownish yellow, not grey or black.
    const [r, g, b] = parseHex(readableVariant("#f5c84b", LIGHT_CARD))!;
    expect(r).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(b);
    const [r2, g2, b2] = parseHex(readableVariant("#5ab8ff", LIGHT_CARD))!;
    expect(b2).toBeGreaterThan(g2);
    expect(g2).toBeGreaterThan(r2);
  });

  it("passes non-hex colours through (theme variables already adapt)", () => {
    expect(readableVariant("var(--muted)", LIGHT_CARD)).toBe("var(--muted)");
    expect(parseHex("var(--muted)")).toBeNull();
  });

  it("avatar initial: dark or white on the person colour, always AA", () => {
    for (const c of [...PALETTE, "#123456", "#808080", "#000000", "#ffffff"])
      expect(contrastRatio(readableOn(c), c), `initial on ${c}`).toBeGreaterThanOrEqual(AA_TEXT);
    // The palette is pastel, so the initial stays the familiar dark navy.
    for (const c of PALETTE) expect(readableOn(c)).toBe("#0f1330");
  });

  it("the icon variant (target 5.5) still clears 3:1 for graphics on its tinted tile", () => {
    // EventIcon: glyph on a tile of 26 % person colour over the card.
    const tint = (c: string, card: string) => {
      const [a, b] = [parseHex(c)!, parseHex(card)!];
      return "#" + a.map((v, i) => Math.round((v * 0.26 + b[i]! * 0.74) * 255).toString(16).padStart(2, "0")).join("");
    };
    for (const c of PALETTE) {
      expect(contrastRatio(readableVariant(c, LIGHT_CARD, 5.5), tint(c, LIGHT_CARD)), `${c} icon, light`).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(readableVariant(c, DARK_CARD, 5.5), tint(c, DARK_CARD)), `${c} icon, dark`).toBeGreaterThanOrEqual(3);
    }
  });

  it("contrastRatio matches the WCAG anchors", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#ffffff", "#ffffff")).toBeCloseTo(1, 5);
  });
});

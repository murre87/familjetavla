import { describe, expect, it } from "vitest";
import { decimalKey, formatDecimalKey, formatWordsKey, parseDecimal, parseWords, shouldAdoptExternal, wordsKey } from "./syncedText";

describe("shouldAdoptExternal", () => {
  it("adopts a value changed elsewhere", () => {
    expect(shouldAdoptExternal('["match","cup"]', '["match"]', false)).toBe(true);
  });

  it("ignores the echo of the user's own typing", () => {
    // Typing "match, " emits ["match"]; the parent passes that back, and the
    // trailing comma and space must survive.
    expect(shouldAdoptExternal('["match"]', '["match"]', false)).toBe(false);
    expect(shouldAdoptExternal("12", "12", false)).toBe(false);
  });

  it("waits until blur while the field is focused", () => {
    expect(shouldAdoptExternal('["cup"]', '["match"]', true)).toBe(false);
  });
});

describe("words", () => {
  it("parses, trims and drops empties", () => {
    expect(parseWords("match, cup ,")).toEqual(["match", "cup"]);
    expect(parseWords("")).toEqual([]);
  });

  it("round-trips through the key", () => {
    expect(formatWordsKey(wordsKey(["P14", "Blå"]))).toBe("P14, Blå");
    expect(formatWordsKey(wordsKey(undefined))).toBe("");
  });
});

describe("decimal", () => {
  it("accepts a Swedish comma and spaces", () => {
    expect(parseDecimal("12,5")).toBe(12.5);
    expect(parseDecimal("1 234,5")).toBe(1234.5);
    expect(parseDecimal("12,")).toBe(12);
  });

  it("empty means 0, junk and negatives are not values", () => {
    expect(parseDecimal("")).toBe(0);
    expect(parseDecimal("abc")).toBeNull();
    expect(parseDecimal("-3")).toBeNull();
  });

  it("round-trips through the key", () => {
    expect(formatDecimalKey(decimalKey(12.5))).toBe("12,5");
    expect(formatDecimalKey(decimalKey(0))).toBe("0");
  });
});

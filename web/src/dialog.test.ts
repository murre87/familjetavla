import { describe, expect, it } from "vitest";
import { isTabbable, trapTarget } from "./dialog";

// The web side has no DOM test setup (no jsdom), so the sheet behaviour that
// can be decided without a browser lives in pure helpers and is tested here;
// Escape, initial focus and focus restore are exercised in a real browser
// against the demo build (see e2e/dialogs.mjs).

describe("trapTarget: Tab stays inside the sheet", () => {
  const [a, b, c] = ["stäng", "spara", "avbryt"];

  it("wraps from the last element back to the first", () => {
    expect(trapTarget([a, b, c], c, false)).toBe(a);
  });

  it("wraps from the first element back to the last with Shift", () => {
    expect(trapTarget([a, b, c], a, true)).toBe(c);
  });

  it("lets the browser move focus within the sheet", () => {
    expect(trapTarget([a, b, c], a, false)).toBeNull();
    expect(trapTarget([a, b, c], b, false)).toBeNull();
    expect(trapTarget([a, b, c], b, true)).toBeNull();
    expect(trapTarget([a, b, c], c, true)).toBeNull();
  });

  it("starts at an end when focus is on the sheet itself or outside it", () => {
    // The sheet container (tabIndex -1) and anything behind the sheet are
    // both "not in the list": Tab enters at the first element, Shift+Tab
    // at the last.
    expect(trapTarget([a, b, c], null, false)).toBe(a);
    expect(trapTarget([a, b, c], null, true)).toBe(c);
    expect(trapTarget([a, b, c], "bakom bladet", false)).toBe(a);
    expect(trapTarget([a, b, c], "bakom bladet", true)).toBe(c);
  });

  it("a sheet with one button keeps focus on it", () => {
    expect(trapTarget([a], a, false)).toBe(a);
    expect(trapTarget([a], a, true)).toBe(a);
  });

  it("a sheet with nothing to focus leaves focus where it is", () => {
    // useDialog then focuses the sheet itself instead.
    expect(trapTarget([], null, false)).toBeNull();
    expect(trapTarget([], null, true)).toBeNull();
  });
});

describe("isTabbable", () => {
  const el = (over: Partial<Parameters<typeof isTabbable>[0]> = {}) => ({
    tabIndex: 0,
    getClientRects: () => ({ length: 1 }),
    closest: () => null,
    ...over,
  });

  it("accepts a plain visible button", () => {
    expect(isTabbable(el())).toBe(true);
  });

  it("rejects disabled, hidden and tabIndex -1 elements", () => {
    expect(isTabbable(el({ disabled: true }))).toBe(false);
    expect(isTabbable(el({ hidden: true }))).toBe(false);
    expect(isTabbable(el({ tabIndex: -1 }))).toBe(false);
  });

  it("rejects elements inside hidden, inert or aria-hidden subtrees", () => {
    expect(isTabbable(el({ closest: () => ({}) }))).toBe(false);
  });

  it("rejects elements that are not rendered or not visible", () => {
    expect(isTabbable(el({ getClientRects: () => ({ length: 0 }) }))).toBe(false);
    expect(isTabbable(el({ checkVisibility: () => false }))).toBe(false);
    expect(isTabbable(el({ checkVisibility: () => true }))).toBe(true);
  });
});

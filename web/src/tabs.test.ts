import { describe, expect, it } from "vitest";
import { tabKeyTarget } from "./tabs";

describe("tabKeyTarget", () => {
  it("moves right and left", () => {
    expect(tabKeyTarget("ArrowRight", 0, 4)).toBe(1);
    expect(tabKeyTarget("ArrowLeft", 2, 4)).toBe(1);
  });

  it("wraps around both ends", () => {
    expect(tabKeyTarget("ArrowRight", 3, 4)).toBe(0);
    expect(tabKeyTarget("ArrowLeft", 0, 4)).toBe(3);
  });

  it("Home and End jump to the ends", () => {
    expect(tabKeyTarget("Home", 2, 4)).toBe(0);
    expect(tabKeyTarget("End", 1, 4)).toBe(3);
  });

  it("leaves other keys alone", () => {
    expect(tabKeyTarget("Tab", 0, 4)).toBeNull();
    expect(tabKeyTarget("Enter", 0, 4)).toBeNull();
    expect(tabKeyTarget("ArrowDown", 0, 4)).toBeNull();
  });

  it("handles a single tab and none", () => {
    expect(tabKeyTarget("ArrowRight", 0, 1)).toBe(0);
    expect(tabKeyTarget("ArrowRight", 0, 0)).toBeNull();
  });
});

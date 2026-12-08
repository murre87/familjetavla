import { describe, expect, it } from "vitest";
import { boxIdsForDesign } from "./boxprefs";

describe("boxIdsForDesign", () => {
  it("offers every box in the flat design", () => {
    expect(boxIdsForDesign(true)).toEqual(["nu", "idag", "mat", "vecka", "teknik", "person", "todo"]);
  });

  it("offers only the person's week in the classic design (the start page boxes are flat-only)", () => {
    expect(boxIdsForDesign(false)).toEqual(["person"]);
  });
});

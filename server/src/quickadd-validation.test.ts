import { describe, expect, it } from "vitest";
import { eventError, leaveError, shopError, sickError } from "../../web/src/quickaddValidation";

describe("QuickAdd validation", () => {
  it("event needs a title and an end after the start", () => {
    expect(eventError("", "", "")).toMatch(/Skriv vad/);
    expect(eventError("   ", "10:00", "11:00")).toMatch(/Skriv vad/);
    expect(eventError("Tandläkare", "10:00", "10:00")).toMatch(/efter starttiden/);
    expect(eventError("Tandläkare", "10:00", "09:00")).toMatch(/efter starttiden/);
    expect(eventError("Tandläkare", "10:00", "11:00")).toBe("");
    expect(eventError("Tandläkare", "", "")).toBe("");
  });

  it("shopping needs a name", () => {
    expect(shopError("")).toMatch(/Skriv vad/);
    expect(shopError("  ")).toMatch(/Skriv vad/);
    expect(shopError("Mjölk")).toBe("");
  });

  it("sick needs a child", () => {
    expect(sickError("")).toMatch(/Välj vem/);
    expect(sickError("ella")).toBe("");
  });

  it("leave needs a child and a sensible date range", () => {
    expect(leaveError([], "2026-12-21", "2026-12-21")).toMatch(/minst ett barn/);
    expect(leaveError(["ella"], "", "2026-12-21")).toMatch(/Välj datum/);
    expect(leaveError(["ella"], "2026-12-21", "")).toMatch(/Välj datum/);
    expect(leaveError(["ella"], "2026-12-23", "2026-12-21")).toMatch(/efter startdatumet/);
    expect(leaveError(["ella"], "2026-12-21", "2026-12-21")).toBe("");
    expect(leaveError(["ella"], "2026-12-21", "2027-01-06")).toBe("");
  });
});

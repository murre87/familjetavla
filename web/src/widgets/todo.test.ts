import { describe, expect, it } from "vitest";
import { dueText } from "./todo";

describe("dueText: the due date on a to-do", () => {
  it("shows day/month for a real date", () => {
    expect(dueText("2026-12-24")).toBe("24/12");
    expect(dueText("2026-01-05")).toBe("5/1");
    expect(dueText("2028-02-29")).toBe("29/2");
  });

  it("shows nothing instead of NaN/NaN for a garbled value", () => {
    expect(dueText("")).toBe("");
    expect(dueText("snart")).toBe("");
    expect(dueText("2026-13-01")).toBe("");
    expect(dueText("24/12/2026")).toBe("");
  });

  it("shows nothing for a date that does not exist, rather than rolling into the next month", () => {
    expect(dueText("2026-02-31")).toBe("");
    expect(dueText("2026-02-29")).toBe("");
    expect(dueText("2026-04-31")).toBe("");
  });
});

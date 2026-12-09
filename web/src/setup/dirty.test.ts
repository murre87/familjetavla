import { describe, expect, it } from "vitest";
import { hasUnsavedChanges } from "./dirty";

const base = () => ({
  household: { name: "Familjen" },
  people: [{ name: "Emil" }],
  calendars: [{ name: "Familjen" }],
});

describe("hasUnsavedChanges", () => {
  it("is false right after a save (same config, no secrets)", () => {
    expect(hasUnsavedChanges(base(), base(), {})).toBe(false);
  });

  it("notices an edited field", () => {
    const cfg = base();
    cfg.household.name = "Nytt namn";
    expect(hasUnsavedChanges(cfg, base(), {})).toBe(true);
  });

  it("does not care about key order", () => {
    const cfg = { calendars: [{ name: "Familjen" }], people: [{ name: "Emil" }], household: { name: "Familjen" } };
    expect(hasUnsavedChanges(cfg, base(), {})).toBe(false);
  });

  it("ignores an unnamed person or calendar row (saving drops those anyway)", () => {
    const cfg = base();
    cfg.people.push({ name: "  " });
    cfg.calendars.push({ name: "" });
    expect(hasUnsavedChanges(cfg, base(), {})).toBe(false);
  });

  it("notices a named new person", () => {
    const cfg = base();
    cfg.people.push({ name: "Elsa" });
    expect(hasUnsavedChanges(cfg, base(), {})).toBe(true);
  });

  it("counts a typed secret, and removing one (null), but not an emptied field", () => {
    expect(hasUnsavedChanges(base(), base(), { "ha.token": "abc" })).toBe(true);
    expect(hasUnsavedChanges(base(), base(), { "admin.pin": null })).toBe(true);
    expect(hasUnsavedChanges(base(), base(), { "ha.token": "" })).toBe(false);
    expect(hasUnsavedChanges(base(), base(), { "ha.token": undefined })).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { restOfWeek } from "./restweek";
import type { Dashboard } from "../../server/src/types";

const day = (key: string, isToday = false): Dashboard["days"][number] => ({
  key,
  name: key,
  date: key,
  isToday,
  childrenHome: [],
  events: [],
});
const keys = (ds: Dashboard["days"]) => ds.map((d) => d.key);

describe("restOfWeek – idag till söndag", () => {
  it("måndag visar hela veckan mån–sön, inte nästa måndag", () => {
    const days = ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27"].map((k, i) => day(k, i === 0));
    expect(keys(restOfWeek(days))).toEqual(keys(days));
    expect(keys(restOfWeek([...days, day("2026-12-28")]))).toEqual(keys(days));
  });
  it("onsdag visar bara ons–sön", () => {
    const days = ["2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27", "2026-12-28", "2026-12-29"].map((k, i) => day(k, i === 0));
    expect(keys(restOfWeek(days))).toEqual(["2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27"]);
  });
  it("söndag visar bara söndagen", () => {
    const days = ["2026-12-27", "2026-12-28"].map((k, i) => day(k, i === 0));
    expect(keys(restOfWeek(days))).toEqual(["2026-12-27"]);
  });
  it("passerade dagar före idag kapas bort", () => {
    const days = [day("2026-12-22"), day("2026-12-23", true), day("2026-12-24")];
    expect(keys(restOfWeek(days))).toEqual(["2026-12-23", "2026-12-24"]);
  });
});

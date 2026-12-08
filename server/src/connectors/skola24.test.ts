import { afterEach, describe, expect, it, vi } from "vitest";
import { skola24Lessons, skola24Weeks } from "./skola24.js";

afterEach(() => vi.unstubAllGlobals());

describe("Skola24 fetch window", () => {
  it("covers every ISO week of the board's 63 days, also across a year boundary", () => {
    // Monday 2026-10-19 + 63 days = Monday 2026-12-21: weeks 43–52, ten renders.
    const weeks = skola24Weeks(new Date(2026, 9, 19), new Date(2026, 11, 21));
    expect(weeks).toHaveLength(10);
    expect(weeks[0]).toEqual({ year: 2026, week: 43 });
    expect(weeks.at(-1)).toEqual({ year: 2026, week: 52 });
    // Across New Year the ISO year follows the week, not the calendar year.
    const ny = skola24Weeks(new Date(2026, 11, 28), new Date(2027, 0, 11));
    expect(ny).toEqual([
      { year: 2026, week: 53 },
      { year: 2027, week: 1 },
      { year: 2027, week: 2 },
    ]);
  });

  it("fetches lessons for the whole range, not just the first six weeks", async () => {
    const rendered: number[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
      const body = JSON.parse(String(init.body ?? "{}")) as Record<string, unknown>;
      const data = url.endsWith("get/timetable/render/key")
        ? { key: "k" }
        : url.endsWith("get/active/school/years")
          ? { activeSchoolYears: [{ guid: "y1" }] }
          : url.endsWith("render/timetable")
            ? (rendered.push(Number(body.week)),
              { lessonInfo: [{ timeStart: "08:00", timeEnd: "08:50", dayOfWeekNumber: 1, texts: ["Matte", "", "Sal 1"] }] })
            : {};
      return new Response(JSON.stringify({ data }), { status: 200, headers: { "content-type": "application/json" } });
    });
    const from = new Date(2026, 9, 19); // Monday, week 43
    const to = new Date(2026, 11, 21, 23, 59); // 63 days later, week 52
    const evs = await skola24Lessons({ host: "x.skola24.se", unitGuid: "u", classGuid: "c" }, from, to);
    expect(rendered).toEqual([43, 44, 45, 46, 47, 48, 49, 50, 51, 52]);
    expect(evs).toHaveLength(10);
    // The last lesson is nine weeks out – beyond the old six-week cap.
    expect(evs.at(-1)!.start).toEqual(new Date(2026, 11, 21, 8, 0));
  });
});

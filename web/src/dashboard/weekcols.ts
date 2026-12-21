import type { Dashboard } from "../../../server/src/types";
import type { BoxPref } from "../../../server/src/boxprefs";

export type WeekEvent = Dashboard["days"][number]["events"][number];
export interface WeekCol {
  key: string;
  name: string;
  initial: string;
  color: string;
  family?: boolean;
}

/** Whom an event is about: the people it names, none = the whole family. */
export const eventPeople = (e: WeekEvent, known: Set<string>) => (e.whoAll?.length ? e.whoAll : e.who ? [e.who] : []).filter((n) => known.has(n));

/**
 * The calendars of the week, always all of them: "Gemensamt" first, then every
 * child – also a quiet week (Emil 2026-12-21: four calendars in all, the shared
 * one must never be dropped). A home without children gets the people who have
 * something this week instead.
 */
export function weekColumns(data: Dashboard): WeekCol[] {
  const family: WeekCol = { key: "family", name: "Gemensamt", initial: "G", color: "var(--muted)", family: true };
  const children = data.people.filter((p) => p.kind === "child");
  if (children.length) return [family, ...children.map((p) => ({ key: p.id, name: p.name, initial: p.initial, color: p.color }))];
  const known = new Set(data.people.map((p) => p.name));
  const used = new Set<string>();
  for (const d of data.days)
    for (const e of d.events) {
      const who = eventPeople(e, known);
      if (who.length === 1) used.add(who[0]!);
    }
  const people = data.people.filter((p) => used.has(p.name)).map((p) => ({ key: p.id, name: p.name, initial: p.initial, color: p.color }));
  return [family, ...people];
}

/** When the child's school day ends (and whether there is gym), for the week's columns. */
/**
 * When the child's school day ends that day: from the day itself (every day, also further on and at the other
 * home), else from this week's school days (an older server). `mode` is the box setting "När skolan slutar".
 */
export function schoolEnd(data: Dashboard, name: string, day: Dashboard["days"][number], mode?: BoxPref["schoolEnd"]): { end: string; gym: boolean; home: boolean } | undefined {
  if (mode === "off") return undefined;
  const fromDay = day.schoolEnds?.find((s) => s.name === name);
  if (fromDay) return mode === "home" && !fromDay.home ? undefined : fromDay;
  const lessons = data.school?.find((k) => k.name === name)?.days.find((d) => d.dayKey === day.key)?.lessons;
  if (!lessons?.length) return undefined;
  return { end: lessons[lessons.length - 1]!.end, gym: lessons.some((l) => l.gym), home: true };
}


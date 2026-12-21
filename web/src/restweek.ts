import type { Dashboard } from "../../server/src/types";

type Day = Dashboard["days"][number];

/**
 * Resten av aktuell vecka: idag till söndag, aldrig passerade dagar och
 * aldrig nästa vecka (Emil 2026-12-21). Måndag ger mån–sön, onsdag ons–sön,
 * söndag bara söndagen. Dagar före idag (om servern någon gång skickar dem)
 * kapas bort.
 */
export function restOfWeek(days: Day[]): Day[] {
  const today = days.findIndex((d) => d.isToday);
  const from = today >= 0 ? days.slice(today) : days;
  if (!from.length) return from;
  const first = new Date(`${from[0]!.key}T12:00:00`);
  if (Number.isNaN(first.getTime())) return from.slice(0, 1);
  // getDay: 0 = söndag … 6 = lördag. Dagar kvar till och med söndag.
  const left = first.getDay() === 0 ? 1 : 8 - first.getDay();
  return from.slice(0, left);
}

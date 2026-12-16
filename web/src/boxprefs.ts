import { useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { BOX_IDS, parsePrefs, withPref, type BoxId, type BoxPref, type BoxPrefs } from "../../server/src/boxprefs";

/** Settings per box (text size, density, hidden, days …) for just this screen: the iPad and the hall screen want different things. */
const KEY = "familjetavla.boxes";
const listeners = new Set<() => void>();
let cache: BoxPrefs | null = null;

function read(): BoxPrefs {
  if (cache === null) {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(KEY);
    } catch {
      /* private mode: kept in memory only */
    }
    cache = parsePrefs(raw);
  }
  return cache;
}

function write(next: BoxPrefs) {
  cache = next;
  try {
    if (Object.keys(next).length) localStorage.setItem(KEY, JSON.stringify(next));
    else localStorage.removeItem(KEY);
  } catch {
    /* private mode */
  }
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useBoxPrefs() {
  const prefs = useSyncExternalStore(subscribe, read, read);
  return {
    prefs,
    setPref: (id: BoxId, patch: Partial<BoxPref>) => write(withPref(read(), id, patch)),
    resetPref: (id: BoxId) => write(withPref(read(), id, null)),
    resetAll: () => write({}),
  };
}

/** What a box needs to carry its own settings: extra classes, a style for its place in the grid, and the hold-to-open handlers. */
export interface BoxProps {
  className: string;
  style?: CSSProperties;
  handlers: Record<string, unknown>;
  /** Text size for Fit (grows only as far as the box has room). */
  base?: number;
  /** The cog that opens this box's settings. */
  gear?: ReactNode;
  /**
   * The keyboard way out of the box: an invisible button stretched over it (`.card-open`,
   * pointer-events: none), like the other boxes. Only boxes with one natural
   * destination page carry one; the rows inside stay buttons of their own.
   */
  open?: ReactNode;
}

export function boxClass(p: BoxPref | undefined): string {
  return `has-prefs ${p?.density ? `dens-${p.density}` : ""}`.trim();
}

/**
 * Which start-page boxes the family's card choice (Inställningar → Startskärm)
 * switches off. The choice is the user's and survives the move from the
 * classic design: Nu/Maten/Veckan follow their cards, Idag (weather, waste,
 * school end, one reminder) goes away only when both its cards are off, and
 * the bottom row (Teknik) when all of temperatures/lights/buttons/music are
 * off. "Att göra" is governed by the chosen todo list instead, as before.
 * A box hidden here can still be hidden per screen too (prefs.hidden); it
 * comes back when the card is switched on again in the settings.
 */
export function boxesOffByHomeChoice(home: { id: string; on: boolean }[]): BoxId[] {
  const on = (id: string) => home.find((w) => w.id === id)?.on !== false;
  const off: BoxId[] = [];
  if (!on("now")) off.push("nu");
  if (!on("reminders") && !on("schoolday")) off.push("idag");
  if (!on("meals")) off.push("mat");
  if (!on("week")) off.push("vecka");
  if (!on("temps") && !on("lights") && !on("buttons") && !on("music")) off.push("teknik");
  return off;
}

/** The parts of the bottom row the card choice switches on (see above). */
export function teknikParts(home: { id: string; on: boolean }[]): { temps: boolean; lights: boolean; buttons: boolean; music: boolean } {
  const on = (id: string) => home.find((w) => w.id === id)?.on !== false;
  return { temps: on("temps"), lights: on("lights"), buttons: on("buttons"), music: on("music") };
}

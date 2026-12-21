/**
 * Utseende per skärm (Emil 2026-12-21): A Meningar är standard, D Kalenderblad
 * kan väljas och då följer hela tavlan det. Sparas på skärmen som temat;
 * befintliga användare utan val landar i A.
 */
export type Look = "a" | "d";
const KEY = "familjetavla.look";
const listeners = new Set<() => void>();

export function readLook(): Look {
  try {
    const q = new URLSearchParams(location.search).get("utseende");
    if (q === "d" || q === "a") return q;
    return localStorage.getItem(KEY) === "d" ? "d" : "a";
  } catch {
    return "a";
  }
}

export function applyLook(look: Look) {
  document.documentElement.dataset.look = look;
}

export function saveLook(look: Look): Look {
  try {
    if (look === "d") localStorage.setItem(KEY, "d");
    else localStorage.removeItem(KEY);
  } catch {
    /* private mode */
  }
  applyLook(look);
  for (const fn of listeners) fn();
  return look;
}

export function onLookChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

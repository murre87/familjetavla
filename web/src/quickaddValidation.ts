/**
 * QuickAdd ("Lägg till från mobilen") validation, kept pure so it can be tested.
 * Each function returns the Swedish message to show, or "" when the input is fine.
 * The forms show the message instead of silently disabling the button, so it is
 * clear what is missing.
 */
export function eventError(title: string, time: string, end: string): string {
  if (!title.trim()) return "Skriv vad det gäller.";
  if (time && end && end <= time) return "Sluttiden måste vara efter starttiden.";
  return "";
}

export function shopError(name: string): string {
  return name.trim() ? "" : "Skriv vad ni behöver.";
}

export function sickError(who: string): string {
  return who ? "" : "Välj vem som är sjuk.";
}

export function leaveError(who: string[], from: string, to: string): string {
  if (!who.length) return "Välj minst ett barn.";
  if (!from || !to) return "Välj datum för lovet.";
  if (to < from) return "Slutdatumet måste vara samma dag eller efter startdatumet.";
  return "";
}

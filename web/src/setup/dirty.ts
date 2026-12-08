/**
 * Does the wizard hold changes that have not been saved yet? Compared against
 * the last config the server answered with, so "Till tavlan" can ask before
 * throwing the edits away instead of silently dropping them.
 *
 * A person or calendar that was added but never named does not count: saving
 * leaves such unfinished rows out, so they are not a change worth warning
 * about on their own. A typed secret counts (null = "remove the saved one",
 * e.g. the PIN); an emptied secret field does not.
 */
export function hasUnsavedChanges<T extends { people: { name: string }[]; calendars: { name: string }[] }>(
  cfg: T,
  saved: T,
  secrets: Record<string, string | null | undefined>,
): boolean {
  if (Object.values(secrets).some((v) => v !== undefined && v !== "")) return true;
  const normalize = (c: T) => ({ ...c, people: c.people.filter((p) => p.name.trim()), calendars: c.calendars.filter((x) => x.name.trim()) });
  return stableStringify(normalize(cfg)) !== stableStringify(normalize(saved));
}

/** JSON with sorted keys, so rebuilding an object in another key order is not a "change". */
function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

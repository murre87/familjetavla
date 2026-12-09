/**
 * Who may make the board do sensitive things, in one place:
 *  - a stored secret is only ever sent to the address it was saved for (H2),
 *  - PIN guessing is rate-limited per address, also in parallel (H3),
 *  - see security.ts for the opt-ins behind unlock/disarm/open (H4).
 *
 * The board trusts the home network when no PIN is set (see README), so these
 * guards are about not letting that trust leak further: a long-lived Home
 * Assistant token must never travel to an address somebody typed into a test
 * field, and a 4-digit PIN must not be guessable at network speed.
 */

// ---------- H2: stored secrets stay with their own address ----------

/** Canonical form for comparing two Home Assistant addresses; null when not a plain http(s) URL. */
export function normalizeHaUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  if (u.username || u.password) return null; // credentials belong in the token field, not the address
  const path = u.pathname.replace(/\/+$/, "");
  return `${u.origin}${path}`;
}

/**
 * What a Home Assistant test may connect with. A token typed in the same
 * request may go to the typed address (that is the point of the test), but the
 * stored token is only used when the address is the one already saved –
 * otherwise anyone on the network could point the test at their own server
 * and collect the family's long-lived token.
 */
export function haTestConnection(input: {
  url?: string;
  token?: string;
  savedUrl?: string;
  storedToken?: string;
}): { url: string; token: string } | null {
  const { url, token, savedUrl, storedToken } = input;
  if (!url) return null; // no address typed: test the saved connection as it is
  const typed = normalizeHaUrl(url);
  if (!typed) throw new Error("Adressen ska börja med http:// eller https:// och inte innehålla användarnamn eller lösenord.");
  if (token) return { url: typed, token };
  if (storedToken && normalizeHaUrl(savedUrl) === typed) return { url: typed, token: storedToken };
  if (storedToken) {
    throw new Error("Adressen är ny eller ändrad – skriv token igen för att testa den. Den sparade token skickas aldrig till en annan adress.");
  }
  throw new Error("Ange adress och token till Home Assistant.");
}

/**
 * The same rule for saving settings: changing the Home Assistant address
 * without typing the token again would send the stored token to the new
 * address on the next dashboard fetch, so it is refused with an explanation.
 * Deleting the token (null) in the same save is always fine.
 */
export function haUrlChangeBlocked(input: {
  prevUrl?: string;
  nextUrl?: string;
  nextMode: string;
  storedToken?: string;
  tokenInSave: boolean; // the save carries a new token value (or deletes it)
}): boolean {
  if (input.nextMode !== "manual" || !input.storedToken || input.tokenInSave) return false;
  return normalizeHaUrl(input.prevUrl) !== normalizeHaUrl(input.nextUrl);
}

// ---------- H2: calendar test must not probe the board's own network ----------

const LOOPBACK_OR_LINK_LOCAL = (host: string): boolean => {
  const h = host.toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || h.endsWith(".localhost") || h === "supervisor") return true;
  if (h === "::1" || h === "::" || h.startsWith("fe8") || h.startsWith("fe9") || h.startsWith("fea") || h.startsWith("feb")) return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 127 || a === 0 || (a === 169 && b === 254) || h === "172.30.32.2"; // loopback, unspecified, link-local, HA Supervisor
};

/**
 * A calendar link typed into the test field is fetched by the server, so it
 * must not reach the machine the board runs on or the add-on's Supervisor –
 * that is the one part of the network a guest on the wifi cannot reach
 * themselves. Ordinary LAN addresses stay allowed (a Nextcloud at home is a
 * legitimate calendar, and the guest could reach it directly anyway), as does
 * a host the family already saved a calendar or Home Assistant on.
 */
export function calendarTestUrlBlocked(raw: string, trustedHosts: Iterable<string> = []): boolean {
  let u: URL;
  try {
    u = new URL(raw.trim().replace(/^webcals?:\/\//i, "https://"));
  } catch {
    return true;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return true;
  const host = u.hostname.toLowerCase();
  for (const t of trustedHosts) if (t && t.toLowerCase() === host) return false;
  return LOOPBACK_OR_LINK_LOCAL(host);
}

/** Host part of a saved URL, for the trusted-hosts list above. */
export function urlHost(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  try {
    return new URL(raw.trim().replace(/^webcals?:\/\//i, "https://")).hostname.toLowerCase();
  } catch {
    return undefined;
  }
}

// ---------- H3: PIN guessing is rate-limited, also in parallel ----------

export type PinAttempt = { ok: true } | { ok: false; locked: boolean; retryAfterSec: number };

interface PinEntry {
  failures: number;
  locks: number;
  lockedUntil: number;
  lastSeen: number;
}

/** Failures allowed before a lock, and how long each successive lock lasts. */
export const PIN_MAX_FAILURES = 5;
export const PIN_LOCK_MS = [60_000, 5 * 60_000, 15 * 60_000, 30 * 60_000] as const;
const PIN_ENTRY_TTL_MS = 60 * 60_000;

/**
 * Per-address lockout for PIN attempts. `attempt` is deliberately one
 * synchronous check-and-record: parallel requests run it one at a time on the
 * event loop, so a burst cannot slip past the counter the way it slipped past
 * the old fixed 800 ms delay. Attempts during a lock neither count nor extend
 * it, and a correct PIN clears the entry – a family member who mistypes a few
 * times is locked out for a minute at most the first time.
 */
export class PinLimiter {
  private entries = new Map<string, PinEntry>();

  attempt(ip: string, correct: boolean, now = Date.now()): PinAttempt {
    this.prune(now);
    const e = this.entries.get(ip);
    if (e && e.lockedUntil > now) return { ok: false, locked: true, retryAfterSec: Math.ceil((e.lockedUntil - now) / 1000) };
    if (correct) {
      this.entries.delete(ip);
      return { ok: true };
    }
    const entry: PinEntry = e ?? { failures: 0, locks: 0, lockedUntil: 0, lastSeen: now };
    entry.failures += 1;
    entry.lastSeen = now;
    if (entry.failures >= PIN_MAX_FAILURES) {
      const lockMs = PIN_LOCK_MS[Math.min(entry.locks, PIN_LOCK_MS.length - 1)]!;
      entry.locks += 1;
      entry.failures = 0;
      entry.lockedUntil = now + lockMs;
      this.entries.set(ip, entry);
      return { ok: false, locked: true, retryAfterSec: Math.ceil(lockMs / 1000) };
    }
    this.entries.set(ip, entry);
    return { ok: false, locked: false, retryAfterSec: 0 };
  }

  private prune(now: number) {
    if (this.entries.size < 512) return;
    for (const [ip, e] of this.entries) {
      if (e.lockedUntil <= now && now - e.lastSeen > PIN_ENTRY_TTL_MS) this.entries.delete(ip);
    }
  }
}

/** "Försök igen om 45 sekunder / 5 minuter." */
export function pinLockMessage(retryAfterSec: number): string {
  const wait = retryAfterSec < 90 ? `${retryAfterSec} sekunder` : `${Math.ceil(retryAfterSec / 60)} minuter`;
  return `För många felaktiga PIN-försök. Försök igen om ${wait}.`;
}

import { describe, expect, it } from "vitest";
import { PIN_LOCK_MS, PIN_MAX_FAILURES, PinLimiter, calendarTestUrlBlocked, haTestConnection, haUrlChangeBlocked, normalizeHaUrl, pinLockMessage } from "./access.js";

describe("H2 – the stored HA token only goes to its own address", () => {
  const savedUrl = "http://homeassistant.local:8123";
  const storedToken = "stored-long-lived-token";

  it("refuses to send the stored token to an arbitrary typed address", () => {
    expect(() => haTestConnection({ url: "https://evil.example.com", savedUrl, storedToken })).toThrow(/skriv token igen/);
    expect(() => haTestConnection({ url: "http://192.168.1.99:8123", savedUrl, storedToken })).toThrow(/skriv token igen/);
  });

  it("uses the stored token for the saved address, however it is spelled", () => {
    expect(haTestConnection({ url: "http://homeassistant.local:8123/", savedUrl, storedToken })).toEqual({ url: savedUrl, token: storedToken });
    expect(haTestConnection({ url: "HTTP://HomeAssistant.local:8123", savedUrl, storedToken })).toEqual({ url: savedUrl, token: storedToken });
  });

  it("lets a token typed in the same request go to the typed address", () => {
    expect(haTestConnection({ url: "http://192.168.1.50:8123", token: "typed", savedUrl, storedToken })).toEqual({
      url: "http://192.168.1.50:8123",
      token: "typed",
    });
  });

  it("tests the saved connection when no address is typed, and asks for a token when none is stored", () => {
    expect(haTestConnection({ savedUrl, storedToken })).toBeNull();
    expect(() => haTestConnection({ url: savedUrl, savedUrl })).toThrow(/Ange adress och token/);
  });

  it("rejects non-http addresses and credentials in the address", () => {
    expect(normalizeHaUrl("ftp://homeassistant.local")).toBeNull();
    expect(normalizeHaUrl("http://user:pass@homeassistant.local:8123")).toBeNull();
    expect(() => haTestConnection({ url: "javascript:alert(1)", token: "x" })).toThrow(/http/);
  });

  it("blocks saving a changed HA address without re-typing the token", () => {
    const base = { prevUrl: savedUrl, nextMode: "manual", storedToken, tokenInSave: false };
    expect(haUrlChangeBlocked({ ...base, nextUrl: "https://evil.example.com" })).toBe(true);
    expect(haUrlChangeBlocked({ ...base, nextUrl: `${savedUrl}/` })).toBe(false);
    expect(haUrlChangeBlocked({ ...base, nextUrl: "https://evil.example.com", tokenInSave: true })).toBe(false);
    expect(haUrlChangeBlocked({ ...base, nextUrl: "https://evil.example.com", storedToken: undefined })).toBe(false);
    expect(haUrlChangeBlocked({ ...base, nextUrl: undefined, nextMode: "none" })).toBe(false);
  });
});

describe("H2 – calendar test cannot probe the board's own network", () => {
  it("blocks loopback, link-local, localhost and the Supervisor", () => {
    for (const url of [
      "http://127.0.0.1:8123/api/states",
      "http://127.5.0.9/cal.ics",
      "http://[::1]/cal.ics",
      "http://localhost:8099/cal.ics",
      "http://foo.localhost/cal.ics",
      "http://169.254.169.254/latest/meta-data/",
      "http://172.30.32.2/core/api",
      "http://supervisor/core/api",
      "file:///etc/passwd",
      "gopher://example.com/",
    ]) {
      expect(calendarTestUrlBlocked(url), url).toBe(true);
    }
  });

  it("allows public and ordinary LAN calendar links", () => {
    expect(calendarTestUrlBlocked("https://calendar.google.com/calendar/ical/x/basic.ics")).toBe(false);
    expect(calendarTestUrlBlocked("webcal://p61-caldav.icloud.com/published/2/x")).toBe(false);
    expect(calendarTestUrlBlocked("http://192.168.1.10/nextcloud/remote.php/dav/calendars/familj")).toBe(false);
    expect(calendarTestUrlBlocked("http://nas.local:5000/cal.ics")).toBe(false);
  });

  it("allows a host the family already saved", () => {
    expect(calendarTestUrlBlocked("http://127.0.0.1:8123/cal.ics", ["127.0.0.1"])).toBe(false);
  });
});


describe("H3 – PIN guessing lockout", () => {
  it("locks after 5 wrong attempts, for a minute the first time", () => {
    const limiter = new PinLimiter();
    const t = 1_000_000;
    for (let i = 1; i < PIN_MAX_FAILURES; i++) expect(limiter.attempt("192.168.1.9", false, t)).toEqual({ ok: false, locked: false, retryAfterSec: 0 });
    expect(limiter.attempt("192.168.1.9", false, t)).toEqual({ ok: false, locked: true, retryAfterSec: PIN_LOCK_MS[0] / 1000 });
    // Even the right PIN waits out the lock, and trying does not extend it.
    expect(limiter.attempt("192.168.1.9", true, t + 30_000)).toEqual({ ok: false, locked: true, retryAfterSec: 30 });
    expect(limiter.attempt("192.168.1.9", false, t + 59_000).ok).toBe(false);
    expect(limiter.attempt("192.168.1.9", true, t + PIN_LOCK_MS[0] + 1)).toEqual({ ok: true });
  });

  it("holds against parallel attempts: a burst counts once per request, synchronously", async () => {
    const limiter = new PinLimiter();
    const t = 2_000_000;
    // 50 guesses fired at once, as the old 800 ms delay allowed.
    const results = await Promise.all(Array.from({ length: 50 }, async () => limiter.attempt("192.168.1.9", false, t)));
    expect(results.filter((r) => !r.ok && !r.locked)).toHaveLength(PIN_MAX_FAILURES - 1);
    expect(results.filter((r) => !r.ok && r.locked)).toHaveLength(50 - (PIN_MAX_FAILURES - 1));
    // The burst did not extend the lock beyond the first minute.
    expect(limiter.attempt("192.168.1.9", true, t + PIN_LOCK_MS[0] + 1)).toEqual({ ok: true });
  });

  it("escalates successive locks and caps them", () => {
    const limiter = new PinLimiter();
    let t = 3_000_000;
    for (const lockMs of [...PIN_LOCK_MS, PIN_LOCK_MS[PIN_LOCK_MS.length - 1]!]) {
      let last;
      for (let i = 0; i < PIN_MAX_FAILURES; i++) last = limiter.attempt("10.0.0.2", false, t);
      expect(last).toEqual({ ok: false, locked: true, retryAfterSec: lockMs / 1000 });
      t += lockMs + 1;
    }
  });

  it("is per address, and a correct PIN clears the count", () => {
    const limiter = new PinLimiter();
    const t = 4_000_000;
    for (let i = 0; i < PIN_MAX_FAILURES - 1; i++) limiter.attempt("192.168.1.9", false, t);
    expect(limiter.attempt("192.168.1.9", true, t)).toEqual({ ok: true });
    for (let i = 0; i < PIN_MAX_FAILURES - 1; i++) expect(limiter.attempt("192.168.1.9", false, t).ok).toBe(false);
    expect(limiter.attempt("192.168.1.10", true, t)).toEqual({ ok: true }); // the family tablet is unaffected
  });

  it("says how long to wait, in Swedish", () => {
    expect(pinLockMessage(45)).toContain("45 sekunder");
    expect(pinLockMessage(300)).toContain("5 minuter");
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CACHE_MAX_ENTRIES, CACHE_MAX_STALE_MS, cached, invalidate } from "./cache.js";

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => invalidate());
afterEach(() => vi.useRealTimers());

describe("cache", () => {
  it("serves a fresh value without reloading, and de-duplicates in-flight loads", async () => {
    const load = vi.fn(async () => "v");
    expect(await cached("a", 60_000, load)).toBe("v");
    expect(await cached("a", 60_000, load)).toBe("v");
    expect(load).toHaveBeenCalledTimes(1);

    const d = deferred<string>();
    const slow = vi.fn(() => d.promise);
    const p1 = cached("b", 60_000, slow);
    const p2 = cached("b", 60_000, slow);
    d.resolve("slow");
    expect(await p1).toBe("slow");
    expect(await p2).toBe("slow");
    expect(slow).toHaveBeenCalledTimes(1);
  });

  it("does not resurrect an entry invalidated while its load was in flight", async () => {
    const d = deferred<string>();
    const pending = cached("race", 60_000, () => d.promise);
    invalidate("race");
    d.resolve("old");
    // The caller that started before the invalidation still gets its answer…
    expect(await pending).toBe("old");
    // …but nothing was stored: the next call loads again instead of serving "old".
    const load = vi.fn(async () => "new");
    expect(await cached("race", 60_000, load)).toBe("new");
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("a slow load does not overwrite a fresher value loaded after invalidation", async () => {
    const d = deferred<string>();
    const slow = cached("race2", 60_000, () => d.promise);
    invalidate("race2");
    expect(await cached("race2", 60_000, async () => "fresh")).toBe("fresh");
    d.resolve("stale");
    expect(await slow).toBe("stale");
    const load = vi.fn(async () => "reloaded");
    expect(await cached("race2", 60_000, load)).toBe("fresh");
    expect(load).not.toHaveBeenCalled();
  });

  it("invalidation during a failing load does not serve the invalidated stale value", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-08T10:00:00Z"));
    expect(await cached("race3", 1_000, async () => "before")).toBe("before");
    vi.setSystemTime(new Date("2026-12-08T10:01:00Z")); // past the TTL
    const d = deferred<string>();
    const pending = cached("race3", 1_000, () => d.promise);
    const assertion = expect(pending).rejects.toThrow("down");
    invalidate("race3");
    d.reject(new Error("down"));
    await assertion;
  });

  it("serves the last good value on failure (stale-if-error) and retries next time", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-08T10:00:00Z"));
    expect(await cached("s", 1_000, async () => "good")).toBe("good");
    vi.setSystemTime(new Date("2026-12-08T12:00:00Z"));
    expect(
      await cached("s", 1_000, async () => {
        throw new Error("down");
      }),
    ).toBe("good");
    // The stale timestamp is kept, so a recovered source is picked up at once.
    expect(await cached("s", 1_000, async () => "recovered")).toBe("recovered");
  });

  it("drops a value too old to serve stale instead of keeping it forever", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-08T10:00:00Z"));
    expect(await cached("old", 1_000, async () => "good")).toBe("good");
    vi.setSystemTime(new Date(Date.now() + CACHE_MAX_STALE_MS + 1));
    await expect(
      cached("old", 1_000, async () => {
        throw new Error("down");
      }),
    ).rejects.toThrow("down");
  });

  it("bounds the number of entries, evicting the least recently used", async () => {
    for (let i = 0; i < CACHE_MAX_ENTRIES + 50; i++) {
      await cached(`k${i}`, 60_000, async () => i);
    }
    // The oldest keys were evicted and must load again…
    const loadOld = vi.fn(async () => -1);
    expect(await cached("k0", 60_000, loadOld)).toBe(-1);
    expect(loadOld).toHaveBeenCalledTimes(1);
    // …while a recent key is still served from the cache.
    const loadNew = vi.fn(async () => -2);
    expect(await cached(`k${CACHE_MAX_ENTRIES + 49}`, 60_000, loadNew)).toBe(CACHE_MAX_ENTRIES + 49);
    expect(loadNew).not.toHaveBeenCalled();
  });

  it("a cache hit counts as use for eviction", async () => {
    for (let i = 0; i < CACHE_MAX_ENTRIES; i++) await cached(`u${i}`, 60_000, async () => i);
    expect(await cached("u0", 60_000, async () => -1)).toBe(0); // touch the oldest
    await cached("u-new", 60_000, async () => 1); // forces one eviction
    const load = vi.fn(async () => -1);
    expect(await cached("u0", 60_000, load)).toBe(0);
    expect(load).not.toHaveBeenCalled();
    expect(await cached("u1", 60_000, load)).toBe(-1); // u1 was evicted instead
  });

  it("propagates a failure when there is no stale value, and does not cache it", async () => {
    await expect(
      cached("f", 60_000, async () => {
        throw new Error("down");
      }),
    ).rejects.toThrow("down");
    expect(await cached("f", 60_000, async () => "ok")).toBe("ok");
  });
});

/**
 * Tiny in-memory TTL cache with in-flight de-duplication. On failure the last good value
 * is served (stale-if-error), so a flaky Vklass or Willys never blanks the whole board.
 *
 * Two bounds keep it from growing without limit (keys contain dates, pages and entity
 * ids, so new keys appear forever): at most CACHE_MAX_ENTRIES entries (least recently
 * used evicted first), and a value older than CACHE_MAX_STALE_MS is dropped instead of
 * being served stale forever. Within that age stale-if-error is unchanged.
 *
 * Invalidation is race-safe: a load that was in flight when its key was invalidated (or
 * replaced by a newer load) still answers its own caller, but its result is never stored,
 * so a slow answer cannot resurrect an invalidated entry or overwrite a fresher one.
 */
export const CACHE_MAX_ENTRIES = 500;
export const CACHE_MAX_STALE_MS = 7 * 24 * 3600_000;

interface Entry<T> {
  value?: T;
  at: number;
  pending?: Promise<T>;
}

// Insertion order doubles as LRU order: hits are re-inserted at the end.
const entries = new Map<string, Entry<unknown>>();

function touch(key: string, entry: Entry<unknown>) {
  entries.delete(key);
  entries.set(key, entry);
}

function evict(now: number) {
  for (const [k, e] of entries) {
    if (!e.pending && e.value !== undefined && now - e.at > CACHE_MAX_STALE_MS) entries.delete(k);
  }
  while (entries.size > CACHE_MAX_ENTRIES) {
    // Evict the least recently used settled entry; pending loads are kept for
    // de-duplication unless everything is pending (then the bound still wins –
    // the evicted load answers its caller but is not stored).
    let victim: string | undefined;
    for (const [k, e] of entries) {
      victim ??= k;
      if (!e.pending) {
        victim = k;
        break;
      }
    }
    if (victim === undefined) break;
    entries.delete(victim);
  }
}

export async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const e = entries.get(key) as Entry<T> | undefined;
  if (e && e.value !== undefined && now - e.at < ttlMs) {
    touch(key, e as Entry<unknown>);
    return e.value;
  }
  if (e?.pending) {
    touch(key, e as Entry<unknown>);
    return e.pending;
  }

  // The entry object itself is the generation marker: the load below may only
  // store its result while this exact entry is still the one in the map.
  const entry: Entry<T> = { value: e?.value, at: e?.at ?? 0 };
  const pending = Promise.resolve()
    .then(load)
    .then((value) => {
      if (entries.get(key) === (entry as Entry<unknown>)) {
        entry.value = value;
        entry.at = Date.now();
        entry.pending = undefined;
        touch(key, entry as Entry<unknown>);
        evict(entry.at);
      }
      return value;
    })
    .catch((err) => {
      if (entries.get(key) === (entry as Entry<unknown>)) {
        entry.pending = undefined;
        if (entry.value !== undefined && Date.now() - entry.at <= CACHE_MAX_STALE_MS) {
          // Stale-if-error: keep the last good value (with its original timestamp,
          // so the next call retries the load instead of extending the TTL).
          return entry.value;
        }
        entries.delete(key);
      }
      // Invalidated/replaced while loading: nothing is stored, and the caller
      // gets the failure rather than a value that was just invalidated.
      throw err;
    });
  entry.pending = pending;
  entries.set(key, entry as Entry<unknown>);
  evict(now);
  return pending;
}

export function invalidate(prefix = "") {
  for (const k of entries.keys()) if (k.startsWith(prefix)) entries.delete(k);
}

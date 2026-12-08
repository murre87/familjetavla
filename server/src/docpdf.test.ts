import { describe, expect, it, vi } from "vitest";
import { ConversionQueue, withDeadline } from "./docpdf.js";

const deferred = <T>() => {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("ConversionQueue", () => {
  it("runs one conversion at a time, in order", async () => {
    const q = new ConversionQueue();
    const gates = [deferred<Buffer>(), deferred<Buffer>(), deferred<Buffer>()];
    const started: number[] = [];
    let active = 0;
    let maxActive = 0;
    const jobs = gates.map((g, i) =>
      q.run(`k${i}`, async () => {
        started.push(i);
        maxActive = Math.max(maxActive, ++active);
        const pdf = await g.promise;
        active--;
        return pdf;
      }),
    );
    await tick();
    expect(started).toEqual([0]);
    gates[0].resolve(Buffer.from("a"));
    await tick();
    expect(started).toEqual([0, 1]);
    gates[1].resolve(Buffer.from("b"));
    gates[2].resolve(Buffer.from("c"));
    await expect(Promise.all(jobs)).resolves.toEqual([Buffer.from("a"), Buffer.from("b"), Buffer.from("c")]);
    expect(maxActive).toBe(1);
  });

  it("rejects when the queue is full instead of holding unbounded documents", async () => {
    const q = new ConversionQueue({ maxWaiting: 1 });
    const gate = deferred<Buffer>();
    const first = q.run("a", () => gate.promise);
    const second = q.run("b", async () => Buffer.from("b"));
    await expect(q.run("c", async () => Buffer.from("c"))).rejects.toThrow(/För många dokument/);
    gate.resolve(Buffer.from("a"));
    await expect(first).resolves.toEqual(Buffer.from("a"));
    await expect(second).resolves.toEqual(Buffer.from("b"));
    // Room again once the queue has drained.
    await expect(q.run("c", async () => Buffer.from("c"))).resolves.toEqual(Buffer.from("c"));
  });

  it("the same document twice joins one job, then comes from cache", async () => {
    const q = new ConversionQueue();
    const gate = deferred<Buffer>();
    const job = vi.fn(() => gate.promise);
    const one = q.run("same", job);
    const two = q.run("same", job);
    gate.resolve(Buffer.from("pdf"));
    await expect(one).resolves.toEqual(Buffer.from("pdf"));
    await expect(two).resolves.toEqual(Buffer.from("pdf"));
    await expect(q.run("same", job)).resolves.toEqual(Buffer.from("pdf"));
    expect(job).toHaveBeenCalledTimes(1);
  });

  it("evicts least recently used PDFs by entry count and by bytes", async () => {
    const q = new ConversionQueue({ maxCacheEntries: 2, maxCacheBytes: 100 });
    const job = vi.fn(async () => Buffer.from("x"));
    await q.run("a", job);
    await q.run("b", job);
    await q.run("a", job); // a is fresh again, b is now oldest
    await q.run("c", job); // evicts b
    expect(job).toHaveBeenCalledTimes(3);
    await q.run("a", job);
    await q.run("c", job);
    expect(job).toHaveBeenCalledTimes(3);
    await q.run("b", job); // was evicted, converts again
    expect(job).toHaveBeenCalledTimes(4);

    const byBytes = new ConversionQueue({ maxCacheEntries: 8, maxCacheBytes: 10 });
    const big = vi.fn(async () => Buffer.alloc(6));
    await byBytes.run("a", big);
    await byBytes.run("b", big); // 12 > 10 bytes: a goes
    await byBytes.run("b", big);
    expect(big).toHaveBeenCalledTimes(2);
    await byBytes.run("a", big);
    expect(big).toHaveBeenCalledTimes(3);
    // A single PDF bigger than the whole budget is served but not cached.
    const huge = vi.fn(async () => Buffer.alloc(11));
    await byBytes.run("huge", huge);
    await byBytes.run("huge", huge);
    expect(huge).toHaveBeenCalledTimes(2);
  });

  it("a failed conversion is not cached and does not block the queue", async () => {
    const q = new ConversionQueue();
    const bad = vi.fn().mockRejectedValueOnce(new Error("trasig")).mockResolvedValue(Buffer.from("ok"));
    await expect(q.run("a", bad)).rejects.toThrow("trasig");
    await expect(q.run("b", async () => Buffer.from("b"))).resolves.toEqual(Buffer.from("b"));
    await expect(q.run("a", bad)).resolves.toEqual(Buffer.from("ok"));
    expect(bad).toHaveBeenCalledTimes(2);
  });
});

describe("withDeadline", () => {
  it("passes a result that arrives in time and rejects a stuck one, running cleanup", async () => {
    await expect(withDeadline(Promise.resolve(1), 1000, () => {})).resolves.toBe(1);
    const cleanup = vi.fn();
    await expect(withDeadline(new Promise(() => {}), 10, cleanup)).rejects.toThrow(/för lång tid/);
    expect(cleanup).toHaveBeenCalledTimes(1);
  });
});

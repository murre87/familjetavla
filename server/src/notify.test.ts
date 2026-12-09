import { describe, expect, it, vi } from "vitest";
import { NotificationSender } from "./notify.js";

describe("NotificationSender", () => {
  it("marks sent only after a successful send, then never sends the key again", async () => {
    const s = new NotificationSender();
    const send = vi.fn(async () => {});
    expect(await s.deliver("k", send)).toBe(true);
    expect(await s.deliver("k", send)).toBe(true);
    await s.retryDue();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("a failed send is not marked sent: it is retried after the delay, once", async () => {
    let t = 0;
    const s = new NotificationSender({ now: () => t, retryDelayMs: 60_000 });
    const send = vi.fn().mockRejectedValueOnce(new Error("HA nere")).mockResolvedValue(undefined);
    expect(await s.deliver("k", send)).toBe(false);
    // Still pending: presenting the same key again does not send a second copy.
    expect(await s.deliver("k", send)).toBe(false);
    expect(send).toHaveBeenCalledTimes(1);
    // Not yet due.
    t = 59_000;
    await s.retryDue();
    expect(send).toHaveBeenCalledTimes(1);
    // Due: the retry goes out and lands.
    t = 60_000;
    await s.retryDue();
    expect(send).toHaveBeenCalledTimes(2);
    // Now it is sent, so neither deliver nor retry repeats it.
    expect(await s.deliver("k", send)).toBe(true);
    t = 10 * 60_000;
    await s.retryDue();
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("overlapping deliver calls for one key send only once", async () => {
    const s = new NotificationSender();
    let release!: () => void;
    const send = vi.fn(() => new Promise<void>((r) => (release = r)));
    const first = s.deliver("k", send);
    expect(await s.deliver("k", send)).toBe(false);
    expect(send).toHaveBeenCalledTimes(1);
    release();
    expect(await first).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("gives up after maxAttempts and cools down before the key may be tried again", async () => {
    let t = 0;
    const errors: string[] = [];
    const s = new NotificationSender({ now: () => t, maxAttempts: 3, retryDelayMs: 1000, cooldownMs: 10_000, onError: (label) => errors.push(label) });
    const send = vi.fn(async () => {
      throw new Error("trasig tjänst");
    });
    expect(await s.deliver("k", send, "mobile_app_x")).toBe(false);
    t = 1000;
    await s.retryDue();
    t = 3000; // delay grows: 1s, then 2s
    await s.retryDue();
    expect(send).toHaveBeenCalledTimes(3);
    expect(errors).toEqual(["mobile_app_x", "mobile_app_x", "mobile_app_x"]);
    // Cooling down: even a fresh deliver does not hammer the broken service.
    t = 4000;
    expect(await s.deliver("k", send)).toBe(false);
    await s.retryDue();
    expect(send).toHaveBeenCalledTimes(3);
    // After the cooldown it may be tried again (e.g. the service was fixed).
    t = 13_001;
    const fixed = vi.fn(async () => {});
    expect(await s.deliver("k", fixed)).toBe(true);
    expect(fixed).toHaveBeenCalledTimes(1);
  });

  it("keys are independent: one receiver's failure does not block or repeat another's", async () => {
    let t = 0;
    const s = new NotificationSender({ now: () => t, retryDelayMs: 1000 });
    const okSend = vi.fn(async () => {});
    const badSend = vi.fn().mockRejectedValueOnce(new Error("nere")).mockResolvedValue(undefined);
    expect(await s.deliver("alert:anna", okSend)).toBe(true);
    expect(await s.deliver("alert:bo", badSend)).toBe(false);
    t = 1000;
    await s.retryDue();
    expect(okSend).toHaveBeenCalledTimes(1);
    expect(badSend).toHaveBeenCalledTimes(2);
  });
});

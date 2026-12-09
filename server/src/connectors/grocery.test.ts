import { afterEach, describe, expect, it, vi } from "vitest";
import { AXFOOD_SITES, axfoodAddToCart, axfoodCart, axfoodQty } from "./axfood.js";
import { CG_CART_MAX_AGE_MS, cityGrossMissing, cityGrossRememberedCart } from "./citygross.js";
import { idempotentSend } from "../providers/grocery.js";
import type { ProviderCtx } from "../providers/types.js";

type Call = { url: string; init: RequestInit };
const calls: Call[] = [];
function mock(handler: (url: string, init: RequestInit) => Response) {
  calls.length = 0;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init });
    return handler(url, init);
  });
}
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });

afterEach(() => vi.unstubAllGlobals());

describe("Axfood add to cart", () => {
  it("does not throw after a successful add when reading the cart back fails", async () => {
    mock((url) => {
      if (url.endsWith("/axfood/rest/csrf-token")) return json("csrf1");
      if (url.endsWith("/axfood/rest/cart/addProducts")) return json({});
      if (url.endsWith("/axfood/rest/cart")) return json({}, 401); // session expired between add and read-back
      return json({}, 404);
    });
    const r = await axfoodAddToCart(AXFOOD_SITES.willys!, "JSESSIONID=x", [{ code: "1_ST", qty: 2 }]);
    expect(r).toEqual({ items: null, total: null });
    // The add was sent exactly once: no auth-retry can double the lines.
    expect(calls.filter((c) => c.url.endsWith("/addProducts"))).toHaveLength(1);
  });

  it("still throws AuthExpired when the add itself is refused", async () => {
    mock((url) => {
      if (url.endsWith("/axfood/rest/csrf-token")) return json("csrf1");
      return json({}, 401);
    });
    await expect(axfoodAddToCart(AXFOOD_SITES.willys!, "JSESSIONID=x", [{ code: "1_ST", qty: 1 }])).rejects.toThrow(/gått ut/);
  });
});

describe("Axfood cart quantities", () => {
  it("shows weight lines in grams as g or kg, not thousands of kg", () => {
    // Real cart lines: quantity is grams while the unit says kg.
    expect(axfoodQty(2000, "kg")).toBe("2 kg");
    expect(axfoodQty(2500, "kg")).toBe("2,5 kg");
    expect(axfoodQty(525, "kg")).toBe("525 g");
    expect(axfoodQty(80, "kg")).toBe("80 g");
  });

  it("leaves piece lines and small kg values alone", () => {
    expect(axfoodQty(2, "st")).toBe("2 st");
    expect(axfoodQty(undefined, undefined)).toBe("1 st");
    expect(axfoodQty(2, "kg")).toBe("2 kg");
  });

  it("applies the conversion when reading the cart", async () => {
    mock((url) => {
      if (url.endsWith("/axfood/rest/cart"))
        return json({
          totalPrice: "218,00 kr",
          products: [{ name: "Blandfärs 20% Sverige", quantity: 2000, unit: { name: "kg" }, totalPrice: "218,00 kr" }],
        });
      return json({}, 404);
    });
    const cart = await axfoodCart(AXFOOD_SITES.willys!, "JSESSIONID=x");
    expect(cart.items).toEqual([{ name: "Blandfärs 20% Sverige", qty: "2 kg", price: "218,00 kr" }]);
  });
});

describe("City Gross cart reuse", () => {
  const now = 1_800_000_000_000;
  it("reuses only a recent cart for the same store", () => {
    expect(cityGrossRememberedCart(`c1|${now - 3600_000}|1234`, "1234", now)).toEqual({ id: "c1", fresh: true });
    expect(cityGrossRememberedCart(`c1|${now - CG_CART_MAX_AGE_MS - 1}|1234`, "1234", now)?.fresh).toBe(false);
    expect(cityGrossRememberedCart(`c1|${now}|9999`, "1234", now)?.fresh).toBe(false); // another store
    expect(cityGrossRememberedCart("c1", "1234", now)).toEqual({ id: "c1", fresh: false }); // stored by an older version
    expect(cityGrossRememberedCart(undefined, "1234", now)).toBeNull();
  });

  it("a retry only tops up what is missing relative to the baseline", () => {
    const lines = [
      { code: "a", qty: 2 },
      { code: "b", qty: 1 },
    ];
    const baseline = new Map([["a", 1]]); // one a was already in the cart before the send
    // Both lines landed before the outcome became uncertain: nothing more to add.
    expect(cityGrossMissing(lines, new Map([["a", 3], ["b", 1]]), baseline)).toEqual([]);
    // Only b landed: a is still owed in full, b is not doubled.
    expect(cityGrossMissing(lines, new Map([["a", 1], ["b", 1]]), baseline)).toEqual([{ code: "a", qty: 2 }]);
    // Nothing landed: everything is owed.
    expect(cityGrossMissing(lines, baseline, baseline)).toEqual(lines);
  });
});

describe("idempotent grocery send", () => {
  function ctx(): ProviderCtx & { secrets: Map<string, string> } {
    const secrets = new Map<string, string>();
    return {
      secrets,
      integration: { id: "g1" } as ProviderCtx["integration"],
      settings: {},
      str: () => "",
      secret: (k) => secrets.get(k),
      remember: (k, v) => (v === null ? secrets.delete(k) : secrets.set(k, v)),
    };
  }
  const lines = [{ code: "a", qty: 1, item: "mjölk" }];

  it("answers an identical resend after success from memory instead of adding again", async () => {
    const c = ctx();
    const run = vi.fn(async () => ({ items: 3, total: "42,00 kr" }));
    expect(await idempotentSend(c, lines, run)).toEqual({ items: 3, total: "42,00 kr" });
    expect(await idempotentSend(c, lines, run)).toEqual({ items: 3, total: "42,00 kr" });
    expect(run).toHaveBeenCalledTimes(1);
    // Different lines are a new send.
    await idempotentSend(c, [{ code: "b", qty: 1 }], run);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("shares one attempt between concurrent identical sends", async () => {
    const c = ctx();
    let release!: () => void;
    const run = vi.fn(() => new Promise<{ items: number; total: null }>((res) => (release = () => res({ items: 1, total: null }))));
    const p1 = idempotentSend(c, lines, run);
    const p2 = idempotentSend(c, lines, run);
    release();
    expect(await p1).toEqual({ items: 1, total: null });
    expect(await p2).toEqual({ items: 1, total: null });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("refuses an identical resend after a network failure, but allows retry after an answered failure", async () => {
    const c = ctx();
    await expect(
      idempotentSend(c, lines, async () => {
        throw new Error("Tidsgräns nådd mot www.willys.se");
      }),
    ).rejects.toThrow(/Tidsgräns/);
    const run = vi.fn(async () => ({ items: 1, total: null }));
    await expect(idempotentSend(c, lines, run)).rejects.toThrow(/kontrollera varukorgen/);
    expect(run).not.toHaveBeenCalled();

    const c2 = ctx();
    await expect(
      idempotentSend(c2, lines, async () => {
        throw new Error("Willys svarade 500 på /axfood/rest/cart/addProducts");
      }),
    ).rejects.toThrow(/500/);
    expect(await idempotentSend(c2, lines, run)).toEqual({ items: 1, total: null });
    expect(run).toHaveBeenCalledTimes(1);
  });
});

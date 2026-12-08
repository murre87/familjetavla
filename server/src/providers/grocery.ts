import { cached } from "../cache.js";
import { AXFOOD_SITES, AuthExpired, axfoodAddToCart, axfoodCart, axfoodCommon, axfoodLoginHttp, axfoodOffers, axfoodStoreOptions, axfoodSearch } from "../connectors/axfood.js";
import { CityGrossAuthExpired, cityGrossAdd, cityGrossCart, cityGrossCartItems, cityGrossCartStamp, cityGrossCommon, cityGrossLogin, cityGrossQuantities, cityGrossRememberedCart, cityGrossSearch, cityGrossStore, cityGrossStoreOptions, cityGrossSummary } from "../connectors/citygross.js";
import { IcaAuthExpired, icaAddRows, icaCommon, icaFresh, icaFavoriteStores, icaListId, icaLogin, icaOffers, icaRecipes, icaRefresh, icaRows, icaSearch, type IcaSession } from "../connectors/ica.js";
import type { FoodPart, StoreFoodData } from "../types.js";
import type { ProviderField } from "../types.js";
import type { GroceryProvider, ProviderCtx } from "./types.js";
/** Fields that choose what the Mat tab shows from a store (each part is only fetched when opened). */
const showField = (key: string, label: string): ProviderField => ({ key, label, type: "toggle", default: "true" });
export const SHOW = { list: "showList", cart: "showCart", common: "showCommon", offers: "showOffers", recipes: "showRecipes" } as const;
export const partOn = (ctx: ProviderCtx, part: FoodPart) => ctx.str(SHOW[part]) !== "false";

type SendLine = { code: string; qty: number; item?: string; offerId?: string };
type SendResult = { items: number | null; total: string | null };

/** A finished identical send is answered from memory this long instead of adding again. */
export const SEND_DONE_MS = 10 * 60_000;
/** After a network failure the outcome is unknown; an identical resend is refused this long. */
export const SEND_UNCERTAIN_MS = 3 * 60_000;

interface LastSend {
  fp: string;
  at: number;
  state: "pending" | "done" | "uncertain";
  items?: number | null;
  total?: string | null;
}

const fingerprint = (lines: SendLine[]) =>
  lines
    .map((l) => `${l.code}|${l.qty}|${l.item ?? ""}|${l.offerId ?? ""}`)
    .sort()
    .join("\n");

const inFlight = new Map<string, Promise<SendResult>>();

/**
 * Idempotency for sending the list to a store, whose add calls are not idempotent:
 * - the same send already running (double tap, two boards) shares one attempt;
 * - the same lines sent again shortly after a success (the answer was lost on the way
 *   to the board) return the first result instead of adding everything twice;
 * - the same lines after a network failure, where the store may or may not have taken
 *   them, are refused for a few minutes with a message to check the cart first.
 * A failure the store answered (auth, validation) clears the mark: retrying is safe.
 * Deliberately sending the identical lines twice within ten minutes is treated as a
 * retry; change a quantity or wait if a second identical round is really wanted.
 */
export function idempotentSend(ctx: ProviderCtx, lines: SendLine[], run: () => Promise<SendResult>, now = Date.now()): Promise<SendResult> {
  const fp = fingerprint(lines);
  const key = `${ctx.integration.id}\n${fp}`;
  const running = inFlight.get(key);
  if (running) return running;
  let last: LastSend | null = null;
  try {
    last = JSON.parse(ctx.secret("lastSend") ?? "null") as LastSend | null;
  } catch {
    last = null;
  }
  if (last?.fp === fp) {
    if (last.state === "done" && now - last.at < SEND_DONE_MS) return Promise.resolve({ items: last.items ?? null, total: last.total ?? null });
    if (last.state !== "done" && now - last.at < SEND_UNCERTAIN_MS)
      return Promise.reject(
        new Error("Samma varor skickades nyss, men butiken svarade inte – kontrollera varukorgen eller listan i butiken innan du skickar igen, så det inte blir dubbelt. Saknas varorna kan du skicka igen om några minuter."),
      );
  }
  const remember = (s: LastSend | null) => ctx.remember("lastSend", s ? JSON.stringify(s) : null);
  remember({ fp, at: now, state: "pending" });
  const p = (async () => {
    try {
      const r = await run();
      remember({ fp, at: Date.now(), state: "done", items: r.items, total: r.total });
      return r;
    } catch (e) {
      const uncertain = /Tidsgräns|Kunde inte nå/.test((e as Error).message);
      remember(uncertain ? { fp, at: Date.now(), state: "uncertain" } : null);
      throw e;
    } finally {
      inFlight.delete(key);
    }
  })();
  inFlight.set(key, p);
  return p;
}


function axfoodProvider(id: "willys" | "hemkop", status: "beta" | "experimental"): GroceryProvider {
  const site = AXFOOD_SITES[id];

  async function session(ctx: ProviderCtx, force = false): Promise<string> {
    const existing = ctx.secret("session");
    if (existing && !force) return existing;
    const username = ctx.str("username");
    const password = ctx.secret("password");
    if (!username || !password) throw new Error(`${site.label} är inte inställt.`);
    // A plain request, no hidden browser: fast and it works on both shops (the site's own encrypted login call).
    const cookies = await axfoodLoginHttp(site, username, password);
    ctx.remember("session", cookies);
    return cookies;
  }

  return {
    meta: {
      id,
      category: "grocery",
      name: site.label,
      description: `Skicka inköpslistan till varukorgen på ${site.base.replace("https://www.", "")}. Du väljer produkt första gången, sedan kommer den ihåg.`,
      storePicker: { field: "store" },
      status,
      fields: [
        { key: "username", label: "Personnummer eller kundkortsnummer", type: "text", placeholder: "ÅÅMMDDXXXX", help: "10 eller 12 siffror, eller 16 siffror för kundkort. E-post fungerar inte." },
        { key: "password", label: "Lösenord", type: "password", secret: true, help: "Kontot behöver ett lösenord – BankID går inte att automatisera." },
        { key: "store", label: "Butik", type: "text", optional: true, placeholder: "t.ex. Jönköping", help: "Välj butik i listan. Tomt = en butik på orten där ni bor." },
        showField(SHOW.cart, "Visa varukorgen under Mat"),
        showField(SHOW.common, "Visa mina vanligaste varor under Mat"),
        showField(SHOW.offers, "Visa veckans erbjudanden under Mat"),
      ],
      guide: [
        "Inloggningen görs av tavlan på servern med samma anrop som butikens egen inloggning.",
        "Varorna läggs i varukorgen – du väljer tid och betalar själv i appen.",
        "Inofficiell koppling: kan sluta fungera om butiken ändrar sin webb.",
      ],
    },
    async test(ctx) {
      await session(ctx, true);
      return { ok: true, message: `Inloggad hos ${site.label}.` };
    },
    stores: (ctx) => axfoodStoreOptions(site, ctx.str("__place")),
    async search(ctx, query) {
      // Search works anonymously; with a session the prices match the user's own store.
      return axfoodSearch(site, ctx.secret("session") ?? "", query);
    },
    food: {
      parts: ["cart", "common", "offers"],
      async load(ctx, part) {
        try {
          if (part === "cart") {
            const run = async (force: boolean) => axfoodCart(site, await session(ctx, force));
            try {
              return { cart: await run(false) };
            } catch (e) {
              if (e instanceof AuthExpired) return { cart: await run(true) };
              throw e;
            }
          }
          if (part === "common") {
            // Needs the login (the hidden browser), so it is kept for hours.
            const run = async (force: boolean) => axfoodCommon(site, await session(ctx, force));
            return {
              common: await cached(`food:${id}:common:${ctx.integration.id}`, 6 * 3600_000, async () => {
                try {
                  return await run(false);
                } catch (e) {
                  if (e instanceof AuthExpired) return run(true);
                  throw e;
                }
              }),
            };
          }
          // Offers are open: they work before (and without) a login.
          const r = await cached(`food:${id}:${ctx.str("store") || ctx.str("__place")}`, 30 * 60_000, () => axfoodOffers(site, ctx.str("store") || ctx.str("__place")));
          return { store: r.store, offers: r.offers };
        } catch (e) {
          return { errors: { [part]: (e as Error).message } };
        }
      },
    },
    addToCart: (ctx, lines) =>
      idempotentSend(ctx, lines, async () => {
        try {
          return await axfoodAddToCart(site, await session(ctx), lines);
        } catch (e) {
          // AuthExpired here means the add itself was refused (401/403) or never sent:
          // axfoodAddToCart does not throw after a successful add, so retrying is safe.
          if (e instanceof AuthExpired) return axfoodAddToCart(site, await session(ctx, true), lines);
          throw e;
        }
      }),
  };
}

export const willys = axfoodProvider("willys", "beta");
export const hemkop = axfoodProvider("hemkop", "beta");

export const ICA_LIST = "Familjetavlan";

// The preview searches every item at once: one sign-in/refresh at a time, the rest reuse it.
const icaPending = new Map<string, Promise<IcaSession>>();
/** The signed-in ICA session of this integration: saved, refreshed or a fresh login. */
export function icaSession(ctx: ProviderCtx, force = false): Promise<IcaSession> {
  const key = `${ctx.integration.id}:${force}`;
  let p = icaPending.get(key);
  if (!p) {
    p = icaObtain(ctx, force).finally(() => icaPending.delete(key));
    icaPending.set(key, p);
  }
  return p;
}
async function icaObtain(ctx: ProviderCtx, force: boolean): Promise<IcaSession> {
  let s: IcaSession | null = null;
  const saved = ctx.secret("session");
  if (saved && !force) {
    try {
      s = JSON.parse(saved) as IcaSession;
    } catch {
      s = null;
    }
    if (s && !icaFresh(s)) s = await icaRefresh(s);
  }
  if (!s) {
    const id = ctx.str("username");
    const pin = ctx.secret("password");
    if (!id || !pin) throw new Error("ICA är inte inställt.");
    s = await icaLogin(id, pin);
  }
  ctx.remember("session", JSON.stringify(s));
  return s;
}
/** Run against ICA; one new sign-in if the saved session was refused. */
export async function icaRun<T>(ctx: ProviderCtx, run: (s: IcaSession) => Promise<T>): Promise<T> {
  try {
    return await run(await icaSession(ctx));
  } catch (e) {
    if (e instanceof IcaAuthExpired) return run(await icaSession(ctx, true));
    throw e;
  }
}

/** ICA has no web shop cart to fill: the list goes into one of the ICA app's own shopping lists. */
export const ica: GroceryProvider = {
  meta: {
    id: "ica",
    category: "grocery",
    name: "ICA",
    description: "Lägg inköpslistan i en lista i ICA-appen (ICA:s webbutiks varukorg kan inte fyllas automatiskt). Du handlar sedan med appen i butiken.",
    status: "experimental",
    storePicker: { field: "store", needsLogin: true },
    fields: [
      { key: "username", label: "Personnummer", type: "text", placeholder: "ÅÅÅÅMMDDXXXX", help: "12 siffror." },
      { key: "password", label: "PIN-kod i ICA-appen", type: "password", secret: true, help: "Den kod du har i ICA-appen – inte BankID." },
      { key: "store", label: "Butik för erbjudanden", type: "text", optional: true, help: "Välj bland butikerna du har som favoriter i ICA-appen. Tomt = din första favorit." },
      { key: "webStore", label: "ICA Handla: butiksnummer (valfritt)", type: "text", optional: true, placeholder: "t.ex. 1004015", help: "Webbutikens varukorg kan inte fyllas automatiskt (ICA har botskydd och BankID). Med butiksnumret får varorna en länk som öppnar sökningen i just din butik. Numret står i adressen på handlaprivatkund.ica.se/stores/…" },
      { key: "list", label: "Namn på listan i ICA-appen", type: "text", optional: true, default: ICA_LIST, help: "Skapas om den inte finns." },
      showField(SHOW.list, "Visa listan i ICA-appen under Mat"),
      showField(SHOW.common, "Visa mina vanligaste varor under Mat"),
      showField(SHOW.offers, "Visa erbjudanden under Mat"),
      showField(SHOW.recipes, "Visa receptförslag under Mat"),
    ],
    guide: [
      "Varorna hamnar i en lista i ICA-appen som heter som du valt. Där får du dem sorterade efter butikens gång.",
      "Inofficiell koppling som använder ICA-appens egna anrop – den kan sluta fungera när ICA ändrar något.",
    ],
  },
  async test(ctx) {
    await icaSession(ctx, true);
    return { ok: true, message: "Inloggad hos ICA." };
  },
  food: {
    parts: ["list", "common", "offers", "recipes"],
    async load(ctx, part) {
      const title = ctx.str("list") || ICA_LIST;
      const key = (n: string) => `food:ica:${n}:${ctx.integration.id}:${n === "offers" ? ctx.str("store") : ""}`;
      try {
        if (part === "list") {
          const web = ctx.str("webStore").replace(/\D/g, "");
          return { list: { name: title, rows: await icaRun(ctx, async (s) => icaRows(s, await icaListId(s, title))), webSearch: web ? `https://handlaprivatkund.ica.se/stores/${web}/search?q={q}` : "https://handla.ica.se/" } };
        }
        if (part === "common") return { common: await cached(key("common"), 30 * 60_000, () => icaRun(ctx, (s) => icaCommon(s, 24))) };
        if (part === "offers") {
          const o = await cached(key("offers"), 30 * 60_000, () => icaRun(ctx, (s) => icaOffers(s, 24, ctx.str("store"))));
          return { store: o.store, offers: o.offers };
        }
        return { recipes: await icaRun(ctx, (s) => icaRecipes(s, 6)) };
      } catch (e) {
        return { errors: { [part]: (e as Error).message } };
      }
    },
  },
  stores: (ctx) => icaRun(ctx, (s) => icaFavoriteStores(s)),
  search: (ctx, query) => icaRun(ctx, (s) => icaSearch(s, query)),
  addToCart: (ctx, lines) =>
    idempotentSend(ctx, lines, async () => {
      const title = ctx.str("list") || ICA_LIST;
      const n = await icaRun(ctx, async (s) => icaAddRows(s, await icaListId(s, title), lines.map((l) => ({ name: l.code, qty: l.qty, item: l.item, offerId: l.offerId }))));
      return { items: n, total: null };
    }),
};

export const citygross: GroceryProvider = (() => {
  async function token(ctx: ProviderCtx, force = false): Promise<string> {
    const saved = ctx.secret("session");
    if (saved && !force) {
      const [t, exp] = saved.split("|");
      if (t && Number(exp) - 60_000 > Date.now()) return t;
    }
    const email = ctx.str("username");
    const password = ctx.secret("password");
    if (!email || !password) throw new Error("City Gross är inte inställt.");
    const t = await cityGrossLogin(email, password);
    ctx.remember("session", `${t.token}|${t.expiresAt}`);
    return t.token;
  }
  return {
    meta: {
      id: "citygross",
      category: "grocery",
      name: "City Gross",
      description: "Skicka inköpslistan till varukorgen på citygross.se. Du väljer produkt första gången, sedan kommer den ihåg.",
      status: "experimental",
      storePicker: { field: "store" },
      fields: [
        { key: "username", label: "E-postadress", type: "text", placeholder: "namn@exempel.se" },
        { key: "password", label: "Lösenord", type: "password", secret: true, help: "Kontot behöver ett lösenord – BankID går inte att automatisera." },
        { key: "store", label: "Butik", type: "text", optional: true, placeholder: "t.ex. Jönköping", help: "Välj butik i listan. Tomt = orten där ni bor. Priserna och varukorgen hör till butiken." },
        showField(SHOW.cart, "Visa varukorgen under Mat"),
        showField(SHOW.common, "Visa mina vanligaste varor under Mat"),
      ],
      guide: [
        "Varorna läggs i varukorgen – du väljer tid och betalar själv på citygross.se eller i appen.",
        "Inofficiell koppling som följer webbplatsens egna anrop: kan sluta fungera om City Gross ändrar den.",
      ],
    },
    async test(ctx) {
      await token(ctx, true);
      const st = await cityGrossStore(ctx.str("store") || ctx.str("__place"));
      return { ok: true, message: st ? `Inloggad hos City Gross. Butik: ${st.name}.` : "Inloggad hos City Gross, men ingen butik hittades på orten – skriv ortens namn under Butik." };
    },
    food: {
      parts: ["cart", "common"],
      async load(ctx, part): Promise<StoreFoodData> {
        if (part === "cart") {
          try {
            const id = cityGrossRememberedCart(ctx.secret("cart"), "")?.id;
            return { cart: id ? await cityGrossCartItems(await token(ctx), id) : { items: [] } };
          } catch (e) {
            return { errors: { cart: (e as Error).message } };
          }
        }
        try {
          return { common: await cached(`food:cg:common:${ctx.integration.id}`, 30 * 60_000, async () => cityGrossCommon(await token(ctx))) };
        } catch (e) {
          if (!(e instanceof CityGrossAuthExpired)) return { errors: { common: (e as Error).message } };
          return { common: await cityGrossCommon(await token(ctx, true)) };
        }
      },
    },
    stores: (ctx) => cityGrossStoreOptions(ctx.str("store") || ctx.str("__place")),
    // Search is open; with a store the prices are that store's.
    search: async (ctx, query) => cityGrossSearch(query, String((await cityGrossStore(ctx.str("store") || ctx.str("__place")))?.no ?? "")),
    addToCart: (ctx, lines) =>
      idempotentSend(ctx, lines, async () => {
        // What the cart held before the first attempt: the auth-retry only tops up
        // what is missing relative to it, so it cannot double lines that landed.
        let baseline: Map<string, number> | undefined;
        const run = async (force: boolean) => {
          const t = await token(ctx, force);
          const st = await cityGrossStore(ctx.str("store") || ctx.str("__place"));
          const storeNo = String(st?.no ?? "");
          const remembered = cityGrossRememberedCart(ctx.secret("cart"), storeNo);
          // Only a recent cart for this store is reused; an older one is last round's
          // leftovers, so a fresh cart is opened instead.
          const cart = await cityGrossCart(t, storeNo, remembered?.fresh ? remembered.id : undefined);
          if (cart.id && cart.id !== remembered?.id) ctx.remember("cart", cityGrossCartStamp(cart.id, storeNo));
          baseline ??= cityGrossQuantities(cart);
          return cityGrossSummary(await cityGrossAdd(t, cart, lines, force ? baseline : undefined));
        };
        try {
          return await run(false);
        } catch (e) {
          if (e instanceof CityGrossAuthExpired) return run(true);
          throw e;
        }
      }),
  };
})();

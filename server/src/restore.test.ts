import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

const dir = mkdtempSync(join(tmpdir(), "ft-restore-"));
process.env.DATA_DIR = dir;

async function modules() {
  const store = await import("./store.js");
  const backup = await import("./backup.js");
  return { store, ...backup };
}

/** A known current state that a failed restore must leave untouched. */
async function sentinel() {
  const { store } = await modules();
  const cfg = store.defaultConfig();
  cfg.people = [{ id: "nuvarande", name: "Nuvarande", color: "#3be6a7", kind: "child" }];
  store.saveConfig(cfg);
  store.saveLocal({ shelf: { nuvarande: ["Vantar"] }, shopping: [{ id: "1", name: "Mjölk", done: false }] });
  store.setSecret("admin.pin", "9999");
  store.setSecret("ha.token", "nuvarande-token");
  return store;
}

async function expectSentinel(store: Awaited<ReturnType<typeof sentinel>>) {
  expect(store.loadConfig().people.map((p) => p.name)).toEqual(["Nuvarande"]);
  expect(store.loadLocal().shelf).toEqual({ nuvarande: ["Vantar"] });
  expect(store.getSecret("admin.pin")).toBe("9999");
  expect(store.getSecret("ha.token")).toBe("nuvarande-token");
}

describe("restore – validation before anything is written", () => {
  it("rejects a backup with an invalid local part and leaves the current state untouched", async () => {
    const { makeBackup, restoreBackup } = await modules();
    const store = await sentinel();
    const badLocals: unknown[] = [
      { shopping: "inte en lista" },
      { shopping: [{ id: "1", name: "Mjölk" }] }, // missing done
      { shelf: { maja: "Blöjor" } },
      { sick: { maja: ["inte-ett-datum"] } },
      { volumes: { vardagsrum: "högt" } },
      { chores: [{ id: "c1", personId: "maja", title: "Städa", days: [9] }] },
      "inte ett objekt",
      [],
    ];
    for (const local of badLocals) {
      const file = { ...makeBackup(), local };
      expect(() => restoreBackup(file), JSON.stringify(local)).toThrow(/Listorna i säkerhetskopian/);
      await expectSentinel(store);
    }
  });

  it("rejects a backup whose decrypted secrets are invalid, untouched", async () => {
    const { makeBackup, restoreBackup } = await modules();
    const store = await sentinel();
    // A secret key the board never writes, smuggled into an encrypted backup.
    store.setSecret("evil.key" as never, "x");
    const locked = makeBackup("hemligt");
    store.setSecret("evil.key" as never, null);
    expect(() => restoreBackup(locked, "hemligt")).toThrow(/Inloggningarna i säkerhetskopian/);
    await expectSentinel(store);
  });

  it("rejects a backup with a non-numeric PIN in the secrets, untouched", async () => {
    const { makeBackup, restoreBackup } = await modules();
    const store = await sentinel();
    store.setSecret("admin.pin", "inte-siffror");
    const locked = makeBackup("hemligt");
    store.setSecret("admin.pin", "9999");
    expect(() => restoreBackup(locked, "hemligt")).toThrow(/Inloggningarna i säkerhetskopian/);
    await expectSentinel(store);
  });

  it("rejects damaged secrets and wrong passwords, untouched", async () => {
    const { makeBackup, restoreBackup } = await modules();
    const store = await sentinel();
    const locked = makeBackup("hemligt");
    expect(() => restoreBackup({ ...locked, secrets: "inte.giltigt" }, "hemligt")).toThrow(/skadade/);
    expect(() => restoreBackup({ ...locked, secrets: 42 }, "hemligt")).toThrow(/Inloggningarna/);
    expect(() => restoreBackup(locked, "fel")).toThrow(/Fel lösenord/);
    expect(() => restoreBackup(locked)).toThrow(/har lösenord/);
    await expectSentinel(store);
  });

  it("rejects a backup with invalid settings, untouched", async () => {
    const { makeBackup, restoreBackup } = await modules();
    const store = await sentinel();
    const plain = makeBackup();
    for (const config of [{}, { people: "Maja" }, { people: [{ id: "OGILTIGT ID!", name: "Maja" }] }, null]) {
      expect(() => restoreBackup({ ...plain, config })).toThrow(/ingen säkerhetskopia/);
      await expectSentinel(store);
    }
  });
});

describe("restore – all-or-nothing", () => {
  it("rolls config and local back when writing the secrets fails", async () => {
    const { makeBackup, restoreBackup } = await modules();
    const store = await sentinel();
    const locked = makeBackup("hemligt"); // holds the sentinel state
    // Change the current state, then make secrets.json unwritable-as-a-file.
    const cfg = store.defaultConfig();
    cfg.people = [{ id: "annan", name: "Annan", color: "#3be6a7", kind: "adult" }];
    store.saveConfig(cfg);
    store.saveLocal({ shelf: { annan: ["Mössa"] } });
    rmSync(join(dir, "secrets.json"));
    mkdirSync(join(dir, "secrets.json"));

    expect(() => restoreBackup(locked, "hemligt")).toThrow(/lagts tillbaka/);
    expect(store.loadConfig().people.map((p) => p.name)).toEqual(["Annan"]);
    expect(store.loadLocal().shelf).toEqual({ annan: ["Mössa"] });
    expect(readdirSync(dir).filter((f) => f.endsWith(".tmp"))).toEqual([]);

    rmSync(join(dir, "secrets.json"), { recursive: true });
    store.setSecret("admin.pin", "9999");
  });

  it("secrets in a password backup replace the saved ones; a plain backup keeps them", async () => {
    const { makeBackup, restoreBackup } = await modules();
    const store = await sentinel();
    store.setSecret("ha.token", null);
    const locked = makeBackup("hemligt"); // only the PIN in here
    store.setSecret("ha.token", "nyare-token");

    expect(restoreBackup(locked, "hemligt")).toEqual({ secrets: true });
    expect(store.getSecret("admin.pin")).toBe("9999");
    expect(store.getSecret("ha.token")).toBeUndefined(); // replaced wholesale, not merged

    store.setSecret("ha.token", "behåll-mig");
    expect(restoreBackup(makeBackup())).toEqual({ secrets: false });
    expect(store.getSecret("ha.token")).toBe("behåll-mig");
  });

  it("restores over a corrupt secrets.json, keeping the corrupt file aside", async () => {
    const { makeBackup, restoreBackup } = await modules();
    const store = await sentinel();
    const locked = makeBackup("hemligt");
    writeFileSync(join(dir, "secrets.json"), "{korrupt");
    vi.spyOn(console, "error").mockImplementation(() => {});

    expect(restoreBackup(locked, "hemligt")).toEqual({ secrets: true });
    expect(store.getSecret("admin.pin")).toBe("9999");
    const aside = readdirSync(dir).filter((f) => f.startsWith("secrets.json.corrupt-"));
    expect(aside.length).toBeGreaterThan(0);
    expect(readFileSync(join(dir, aside[aside.length - 1]), "utf8")).toBe("{korrupt");
    vi.restoreAllMocks();
  });

  it("accepts an older backup without local/version and keeps unknown local fields", async () => {
    const { makeBackup, restoreBackup } = await modules();
    const store = await sentinel();
    const plain = makeBackup() as unknown as Record<string, unknown>;
    delete plain.local;
    delete plain.version;
    delete plain.created;
    expect(restoreBackup(plain)).toEqual({ secrets: false });
    expect(store.loadLocal()).toEqual({});

    const withFuture = { ...makeBackup(), local: { shelf: { maja: ["Blöjor"] }, futureField: { x: 1 } } };
    expect(restoreBackup(withFuture)).toEqual({ secrets: false });
    expect(store.loadLocal().shelf).toEqual({ maja: ["Blöjor"] });
    expect((store.loadLocal() as Record<string, unknown>).futureField).toEqual({ x: 1 });
    expect(existsSync(join(dir, "config.json.bak"))).toBe(true);
  });
});

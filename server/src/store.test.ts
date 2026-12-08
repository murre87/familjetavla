import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

/** A fresh store module bound to a fresh data directory (DATA_DIR is read at import). */
async function freshStore() {
  const dir = mkdtempSync(join(tmpdir(), "ft-store-"));
  process.env.DATA_DIR = dir;
  vi.resetModules();
  const store = await import("./store.js");
  return { dir, store };
}

afterEach(() => vi.restoreAllMocks());

describe("store – corrupt files", () => {
  it("quarantines a corrupt local.json once instead of copying it on every read", async () => {
    const { dir, store } = await freshStore();
    writeFileSync(join(dir, "local.json"), "{inte json");
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(store.loadLocal()).toEqual({});
    expect(store.loadLocal()).toEqual({});
    expect(store.loadLocalList()).toEqual([]);

    const aside = readdirSync(dir).filter((f) => f.startsWith("local.json.corrupt-"));
    expect(aside).toHaveLength(1);
    expect(readFileSync(join(dir, aside[0]), "utf8")).toBe("{inte json");
    expect(existsSync(join(dir, "local.json"))).toBe(false);
    expect(error).toHaveBeenCalledTimes(1);

    // The board keeps working: the next save writes a fresh, valid file.
    store.saveLocal({ shelf: { maja: ["Blöjor"] } });
    expect(store.loadLocal().shelf).toEqual({ maja: ["Blöjor"] });
    expect(readdirSync(dir).filter((f) => f.startsWith("local.json.corrupt-"))).toHaveLength(1);
  });

  it("quarantines a corrupt config.json once and falls back to defaults", async () => {
    const { dir, store } = await freshStore();
    writeFileSync(join(dir, "config.json"), "[]"); // valid JSON, wrong shape
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(store.loadConfig().setupComplete).toBe(false);
    expect(readdirSync(dir).filter((f) => f.startsWith("config.json.corrupt-"))).toHaveLength(1);
  });

  it("treats an empty file as corrupt, not as a fresh start", async () => {
    const { dir, store } = await freshStore();
    writeFileSync(join(dir, "local.json"), "");
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(store.loadLocal()).toEqual({});
    expect(readdirSync(dir).filter((f) => f.startsWith("local.json.corrupt-"))).toHaveLength(1);
  });

  it("reads files written by older versions unchanged (no format migration)", async () => {
    const { dir, store } = await freshStore();
    // Shapes as older versions wrote them: partial config, local without newer fields.
    writeFileSync(join(dir, "config.json"), JSON.stringify({ version: 1, setupComplete: true, people: [{ id: "maja", name: "Maja", color: "#3be6a7", kind: "child" }] }));
    writeFileSync(join(dir, "local.json"), JSON.stringify({ shopping: [{ id: "1", name: "Mjölk", done: false }] }));
    expect(store.loadConfig().people.map((p) => p.name)).toEqual(["Maja"]);
    expect(store.loadConfig().dashboard.home.length).toBeGreaterThan(0); // defaults merged in
    expect(store.loadLocalList()).toEqual([{ id: "1", name: "Mjölk", done: false }]);
    expect(readdirSync(dir).filter((f) => f.includes(".corrupt-"))).toEqual([]);
  });
});

describe("store – secrets fail closed", () => {
  it("an undecryptable PIN throws instead of looking like no PIN is set", async () => {
    const { dir, store } = await freshStore();
    store.setSecret("admin.pin", "1234");
    expect(store.getSecret("admin.pin")).toBe("1234");

    // Simulate secret.key being replaced (e.g. restored from the wrong backup).
    writeFileSync(join(dir, "secret.key"), Buffer.alloc(32, 7).toString("base64"));
    vi.resetModules();
    const reopened = await import("./store.js");
    expect(() => reopened.getSecret("admin.pin")).toThrow(reopened.SecretUnreadableError);
    expect(() => reopened.getSecret("admin.pin")).toThrow(/hålls låsta/);
    expect(() => reopened.getSecret("admin.pin")).toThrow(/secrets\.json/);
  });

  it("a damaged PIN value throws; other damaged secrets count as unset", async () => {
    const { dir, store } = await freshStore();
    store.setSecret("admin.pin", "1234");
    store.setSecret("ha.token", "token");
    const file = JSON.parse(readFileSync(join(dir, "secrets.json"), "utf8"));
    file["admin.pin"] = "inte.en.giltig-blobb";
    file["ha.token"] = "inte.en.giltig-blobb";
    writeFileSync(join(dir, "secrets.json"), JSON.stringify(file));
    vi.spyOn(console, "error").mockImplementation(() => {});

    expect(() => store.getSecret("admin.pin")).toThrow(store.SecretUnreadableError);
    expect(store.getSecret("ha.token")).toBeUndefined();
    // …but a backup must not silently drop either of them.
    expect(() => store.exportSecrets()).toThrow(store.SecretUnreadableError);
  });

  it("a corrupt secrets.json fails closed, is kept in place, and is reported once", async () => {
    const { dir, store } = await freshStore();
    store.setSecret("admin.pin", "1234");
    writeFileSync(join(dir, "secrets.json"), "{korrupt");
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(() => store.getSecret("admin.pin")).toThrow(store.SecretUnreadableError);
    expect(() => store.getSecret("admin.pin")).toThrow(store.SecretUnreadableError);
    expect(store.getSecret("ha.token")).toBeUndefined();
    // Kept in place (not renamed away into "no PIN"), reported once, no copies pile up.
    expect(readFileSync(join(dir, "secrets.json"), "utf8")).toBe("{korrupt");
    expect(readdirSync(dir).filter((f) => f.includes(".corrupt-"))).toEqual([]);
    expect(error).toHaveBeenCalledTimes(1);
    // Writing refuses to overwrite the corrupt file with a single secret.
    expect(() => store.setSecret("ha.token", "ny")).toThrow(store.SecretUnreadableError);
    expect(readFileSync(join(dir, "secrets.json"), "utf8")).toBe("{korrupt");
    expect(() => store.exportSecrets()).toThrow(store.SecretUnreadableError);
  });

  it("an empty secrets.json fails closed rather than opening the settings", async () => {
    const { dir, store } = await freshStore();
    store.setSecret("admin.pin", "1234");
    writeFileSync(join(dir, "secrets.json"), "");
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => store.getSecret("admin.pin")).toThrow(store.SecretUnreadableError);
  });

  it("a missing secret.key with saved secrets fails closed instead of minting a new key", async () => {
    const { dir, store } = await freshStore();
    store.setSecret("admin.pin", "1234");
    const { unlinkSync } = await import("node:fs");
    unlinkSync(join(dir, "secret.key"));
    vi.resetModules();
    const reopened = await import("./store.js");
    expect(() => reopened.getSecret("admin.pin")).toThrow(reopened.SecretUnreadableError);
    expect(existsSync(join(dir, "secret.key"))).toBe(false);
  });

  it("no PIN saved is still just no PIN (the board trusts the home network)", async () => {
    const { store } = await freshStore();
    expect(store.getSecret("admin.pin")).toBeUndefined();
    store.setSecret("ha.token", "token");
    expect(store.getSecret("admin.pin")).toBeUndefined();
    expect(store.exportSecrets()).toEqual({ "ha.token": "token" });
  });
});

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { closeSync, copyFileSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, statSync, unlinkSync, writeFileSync, writeSync, chmodSync } from "node:fs";
import { join } from "node:path";
import { HOME_WIDGETS, TAB_IDS, type Config, type SecretKey } from "./types.js";

/**
 * All state lives in one data directory (/data in the add-on, ./data in dev):
 *   config.json  – non-secret settings, safe to back up and inspect
 *   secrets.json – passwords, tokens and private calendar URLs, AES-256-GCM encrypted
 *   secret.key   – the encryption key, created on first start (chmod 600)
 *   local.json   – the built-in shopping list (when Home Assistant's is not used) and travel choices
 */
export const DATA_DIR = process.env.DATA_DIR ?? join(process.cwd(), "data");

const CONFIG_FILE = join(DATA_DIR, "config.json");
const SECRETS_FILE = join(DATA_DIR, "secrets.json");
const KEY_FILE = join(DATA_DIR, "secret.key");
const LOCAL_FILE = join(DATA_DIR, "local.json");
const DEVICES_FILE = join(DATA_DIR, "devices.json");

export function defaultConfig(): Config {
  return {
    version: 1,
    setupComplete: false,
    household: { name: "Familjen" },
    people: [],
    calendars: [],
    integrations: [{ id: "price", category: "price", provider: "spot", settings: { area: "SE3" } }],
    shopping: { source: "local", mappings: {} },
    electricity: { cheapHours: 4, markupOre: 0, gridOre: 0, taxOre: 0, vat: false },
    ha: { mode: process.env.SUPERVISOR_TOKEN ? "supervisor" : "none" },
    schedules: [],
    entities: { cars: [], energy: {}, lights: [], temps: [], lightGroups: [], buttons: [], climates: [], deviceCards: [], graphs: [] },
    dashboard: {
      accent: "#34e0a1",
      theme: "auto",
      home: HOME_WIDGETS.map((id) => ({ id, on: !["temps", "energy", "climates", "chores", "homestatus", "todo"].includes(id) })),
      tabs: TAB_IDS.map((id) => ({ id, on: true })),
      nightFrom: "22:00",
      nightTo: "06:00",
      idleMinutes: 10,
    },
  };
}

function ensureDir() {
  if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });
}

/** Write to a temp file, flush it to disk, then rename – a power cut leaves the old or the new file, never half. */
function writeAtomic(file: string, data: string | Buffer, mode?: number) {
  ensureDir();
  const tmp = `${file}.tmp`;
  try {
    const fd = openSync(tmp, "w", mode ?? 0o644);
    try {
      if (typeof data === "string") writeSync(fd, data, null, "utf8");
      else writeSync(fd, data);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    if (mode !== undefined) chmodSync(tmp, mode);
    renameSync(tmp, file);
  } catch (e) {
    try {
      unlinkSync(tmp);
    } catch {
      /* nothing to clean up */
    }
    throw e;
  }
}

/**
 * Missing file → fallback. A file that can't be read as the expected shape is moved aside
 * once, to <file>.corrupt-<time>, and the fallback used – so nothing is lost when the next
 * save writes a fresh file, and repeated reads don't pile up a new copy (and a new log
 * line) every time. If the move itself fails (read-only fs) the file is left in place and
 * remembered by size+mtime, so it is only reported once per process and per change.
 *
 * With `keepCorrupt` the file is never moved: secrets.json stays where it is so that a
 * corrupt secrets file keeps failing closed (see getSecret) instead of quietly turning
 * into "no PIN set" once it has been renamed away.
 */
const reportedCorrupt = new Map<string, string>();

function corruptSignature(file: string): string {
  try {
    const s = statSync(file);
    return `${s.size}:${s.mtimeMs}`;
  } catch {
    return "";
  }
}

interface ReadResult<T> {
  value: T;
  /** The file exists but could not be read as the expected shape. */
  corrupt: boolean;
}

function readJsonResult<T>(file: string, fallback: T, isValid: (v: unknown) => boolean = () => true, keepCorrupt = false): ReadResult<T> {
  if (!existsSync(file)) return { value: fallback, corrupt: false };
  let raw = "";
  try {
    raw = readFileSync(file, "utf8");
    const v: unknown = JSON.parse(raw);
    if (isValid(v)) {
      reportedCorrupt.delete(file);
      return { value: v as T, corrupt: false };
    }
  } catch {
    /* handled below */
  }
  // An empty file is a truncated write, not a fresh start (a fresh start has no file).
  const signature = corruptSignature(file);
  if (reportedCorrupt.get(file) === signature) return { value: fallback, corrupt: true };
  reportedCorrupt.set(file, signature);
  if (keepCorrupt) {
    console.error(`Familjetavla: kunde inte läsa ${file} – filen lämnas orörd och hemligheterna i den används inte. Återställ den från backup, eller ta bort filen och fyll i lösenorden och PIN-koden igen.`);
    return { value: fallback, corrupt: true };
  }
  const aside = `${file}.corrupt-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  try {
    renameSync(file, aside);
    console.error(`Familjetavla: kunde inte läsa ${file} – flyttade den till ${aside} och startar med standardvärden.`);
  } catch {
    console.error(`Familjetavla: kunde inte läsa ${file} och kunde inte flytta den åt sidan – startar med standardvärden.`);
  }
  return { value: fallback, corrupt: true };
}

function readJson<T>(file: string, fallback: T, isValid: (v: unknown) => boolean = () => true): T {
  return readJsonResult(file, fallback, isValid).value;
}

const isObject = (v: unknown) => typeof v === "object" && v !== null && !Array.isArray(v);

// ---------- Config ----------

let cached: Config | null = null;

export function loadConfig(): Config {
  if (cached) return cached;
  const stored = readJson<Partial<Config>>(CONFIG_FILE, {}, isObject);
  // Shallow-merge onto defaults so new fields in later versions get sane values.
  const base = defaultConfig();
  cached = {
    ...base,
    ...stored,
    household: { ...base.household, ...stored.household },
    shopping: { ...base.shopping, ...stored.shopping },
    electricity: { ...base.electricity, ...stored.electricity },
    ha: { ...base.ha, ...stored.ha },
    entities: { ...base.entities, ...stored.entities },
    dashboard: { ...base.dashboard, ...stored.dashboard },
  } as Config;
  // Widgets/tabs added in later versions are appended (off for widgets, on for tabs).
  const d = cached.dashboard;
  if (!Array.isArray(d.home)) d.home = [];
  if (!Array.isArray(d.tabs)) d.tabs = [];
  for (const k of ["people", "calendars", "integrations", "schedules"] as const) {
    if (!Array.isArray(cached[k])) (cached as unknown as Record<string, unknown[]>)[k] = [];
  }
  // "now" (the big Nu-zon) is the headline of the 2026 layout, so it goes first and on.
  if (!d.home.some((w) => w.id === "now")) d.home.unshift({ id: "now", on: true });
  // "Maten" (school lunch and tonight's dinner) is what the kids look for: on, and first under the Nu zone.
  if (!d.home.some((w) => w.id === "meals")) {
    const at = d.home.findIndex((w) => w.id === "reminders");
    d.home.splice(at >= 0 ? at : d.home.length, 0, { id: "meals", on: true });
  }
  // "Skolan idag" (when the school day ends) sits next to Maten; it hides itself without a schedule.
  if (!d.home.some((w) => w.id === "schoolday")) {
    const at = d.home.findIndex((w) => w.id === "meals");
    d.home.splice(at >= 0 ? at + 1 : d.home.length, 0, { id: "schoolday", on: true });
  }
  // Snabbknappar on the home screen (#101): on, since the card only shows when a button is placed there.
  if (!d.home.some((w) => w.id === "buttons")) {
    const at = d.home.findIndex((w) => w.id === "lights");
    d.home.splice(at >= 0 ? at + 1 : d.home.length, 0, { id: "buttons", on: true });
  }
  // Julkortet (Nordpol): finns för alla, och visas bara under julsäsongen om inte familjen valt "på" (christmas.ts).
  if (!d.home.some((w) => w.id === "jul")) {
    const at = d.home.findIndex((w) => w.id === "now");
    d.home.splice(at >= 0 ? at + 1 : 0, 0, { id: "jul", on: true });
  }
  for (const id of HOME_WIDGETS) if (!d.home.some((w) => w.id === id)) d.home.push({ id, on: false });
  for (const id of TAB_IDS) if (!d.tabs.some((t) => t.id === id)) (id === "food" ? d.tabs.unshift.bind(d.tabs) : d.tabs.push.bind(d.tabs))({ id, on: true });
  return cached;
}

export function saveConfig(config: Config) {
  cached = config;
  // One step back, in case a save goes wrong: config.json.bak
  try {
    if (existsSync(CONFIG_FILE)) copyFileSync(CONFIG_FILE, `${CONFIG_FILE}.bak`);
  } catch {
    /* ignore */
  }
  writeAtomic(CONFIG_FILE, JSON.stringify(config, null, 2));
}

// ---------- Secrets ----------

let keyCache: Buffer | null = null;

/**
 * A saved secret exists but cannot be read (corrupt secrets.json, wrong/missing
 * secret.key, damaged value). This must fail closed: in particular an unreadable
 * admin PIN is never the same as "no PIN set", which would open the settings to
 * the whole network. The message says how to recover.
 */
export class SecretUnreadableError extends Error {
  constructor(detail: string) {
    super(
      `En sparad hemlighet kan inte läsas (${detail}). Inställningarna hålls låsta tills det är åtgärdat. ` +
        `Återställ secret.key och secrets.json från backup i ${DATA_DIR}, eller ta bort secrets.json där och fyll i lösenorden och PIN-koden igen.`,
    );
    this.name = "SecretUnreadableError";
  }
}

function key(): Buffer {
  if (keyCache) return keyCache;
  ensureDir();
  if (!existsSync(KEY_FILE)) {
    // A new key would make every saved secret (including the PIN) unreadable – refuse instead.
    // Any non-empty secrets.json counts, even one too corrupt to parse.
    let savedBytes = 0;
    try {
      savedBytes = statSync(SECRETS_FILE).size;
    } catch {
      /* no secrets file yet */
    }
    if (savedBytes > 2) {
      throw new SecretUnreadableError("secret.key saknas men secrets.json finns");
    }
    writeAtomic(KEY_FILE, randomBytes(32).toString("base64"), 0o600);
  }
  try {
    chmodSync(KEY_FILE, 0o600);
  } catch {
    /* read-only fs: ignore */
  }
  const k = Buffer.from(readFileSync(KEY_FILE, "utf8").trim(), "base64");
  if (k.length !== 32) throw new SecretUnreadableError("secret.key är skadad (fel längd)");
  keyCache = k;
  return k;
}

function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), enc].map((b) => b.toString("base64")).join(".");
}

function decrypt(blob: string): string {
  const parts = typeof blob === "string" ? blob.split(".") : [];
  if (parts.length !== 3) throw new Error("ogiltigt format");
  const [iv, tag, enc] = parts.map((p) => Buffer.from(p, "base64"));
  if (iv.length !== 12 || tag.length !== 16) throw new Error("ogiltigt format");
  const decipher = createDecipheriv("aes-256-gcm", key(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]).toString("utf8");
}

const isSecretsShape = (v: unknown) => isObject(v) && Object.values(v as Record<string, unknown>).every((x) => typeof x === "string");

function secretsFile(): ReadResult<Record<string, string>> {
  return readJsonResult<Record<string, string>>(SECRETS_FILE, {}, isSecretsShape, true);
}

const reportedUnreadable = new Set<string>();

/**
 * The decrypted secret, or undefined when none is saved.
 *
 * Fail closed where it matters: an unreadable admin PIN throws SecretUnreadableError
 * instead of looking like "no PIN set" (which would open the settings) – whether the
 * PIN value itself no longer decrypts or secrets.json as a whole is corrupt. Other
 * secrets that cannot be read count as unset, so the board keeps working without
 * that integration and it can sign in again – absence denies that integration,
 * nothing opens. Writing is stricter: setSecret refuses to touch a corrupt
 * secrets.json, and exportSecrets refuses to silently drop a secret from a backup.
 */
export function getSecret(k: SecretKey): string | undefined {
  const { value: all, corrupt } = secretsFile();
  if (corrupt) {
    if (k === "admin.pin") throw new SecretUnreadableError("secrets.json kan inte läsas");
    return undefined;
  }
  const blob = all[k];
  if (!blob) return undefined;
  try {
    return decrypt(blob);
  } catch (e) {
    if (k === "admin.pin") {
      throw e instanceof SecretUnreadableError ? e : new SecretUnreadableError("PIN-koden kan inte dekrypteras");
    }
    const mark = `${k}:${blob}`;
    if (!reportedUnreadable.has(mark)) {
      reportedUnreadable.add(mark);
      console.error(`Familjetavla: hemligheten ${k} kan inte dekrypteras och räknas som inte satt. Fyll i den igen i inställningarna.`);
    }
    return undefined;
  }
}

export function setSecret(k: SecretKey, value: string | null) {
  const { value: all, corrupt } = secretsFile();
  // Never overwrite a corrupt secrets.json with just this one secret – the rest
  // (including the PIN) may still be recoverable from the file as it stands.
  if (corrupt) throw new SecretUnreadableError("secrets.json kan inte läsas");
  if (value === null || value === "") delete all[k];
  else all[k] = encrypt(value);
  writeAtomic(SECRETS_FILE, JSON.stringify(all, null, 2), 0o600);
}

export function listSecretKeys(): string[] {
  // A corrupt secrets.json lists as empty here so the settings page can still load
  // (via ingress) and explain the problem; getSecret("admin.pin") still fails closed
  // and setSecret still refuses to overwrite the corrupt file.
  return Object.keys(secretsFile().value);
}

// ---------- Local shopping list ----------

export interface LocalItem {
  id: string;
  name: string;
  done: boolean;
  /** Gjord av ett erbjudande: butikens kopplings-id och erbjudandets id (så ICA visar priset på raden). */
  offer?: { store: string; id: string };
}

export interface LocalFile {
  shopping?: LocalItem[];
  /** Varor som skickats till en butik: radens namn (gemener) → butiken och när (för märket i inköpslistan). */
  sentToStore?: Record<string, { store: string; at: string }>;
  /** Veckans middagar: YYYY-MM-DD → "Tacos". */
  dinners?: Record<string, string>;
  /** Hur ofta en middag valts (för favoriter) och vad man brukar handla till den. */
  dinnerStats?: Record<string, { count: number; shopping?: string; last: string }>;
  /** Händelser som utgår (bara på tavlan): travelKey → dagen (YYYY-MM-DD), för att rensa gamla. */
  cancelled?: Record<string, string>;
  /** Musik: the volume last chosen on the board per speaker (0–100), used again when music starts there. */
  volumes?: Record<string, number>;
  /** "Saknas på hyllan" per barn: ["Blöjor", "Extrakläder"]. */
  shelf?: Record<string, string[]>;
  /** Sysslor barnen ska göra (se chores.ts) och vilka som är avbockade per dag (YYYY-MM-DD → id:n). */
  chores?: import("./chores.js").Chore[];
  choreDone?: Record<string, string[]>;
  /** Snällistan i julkortet (se julnice.ts). */
  julNice?: import("./julnice.js").JulNiceItem[];
  /** Senaste version som vi meddelat om (så att samma version bara ger en notis). */
  updateNotified?: string;
  /** Dit/hem-val per händelse, nyckel = travelKey(). */
  travel?: Record<string, import("./types.js").TravelChoice>;
  /** Andra som skjutsar ("Marina", "Ola"), senast använd först – snabbval i Planera veckan. */
  drivers?: string[];
  /** Skolnyheter som någon har läst (id). */
  newsSeen?: string[];
  /** Egna händelser, t.ex. från en skolnyhet: "Workshop på biblioteket" tis 26/10 14:30. */
  ownEvents?: OwnEvent[];
  /** Sjuk/VAB per barn: dagar (YYYY-MM-DD) då förskola, skola och aktiviteter stryks. */
  sick?: Record<string, string[]>;
  /** Lov/ledigt per barn: dagar (YYYY-MM-DD) då skola, förskola och hämtning/lämning utgår (träningar finns kvar). */
  leave?: Record<string, string[]>;
}

export interface OwnEvent {
  id: string;
  /** YYYY-MM-DD */
  date: string;
  /** "14:30", saknas = heldag. */
  time?: string;
  /** "16:30" */
  end?: string;
  title: string;
  personId?: string;
  /** Flera personer (Emil och Alicia); hamnar i Gemensamt med deras färgprickar. */
  personIds?: string[];
  note?: string;
}

export function loadLocal(): LocalFile {
  return readJson<LocalFile>(LOCAL_FILE, {}, isObject);
}

/** Merge into local.json so the shopping list and travel choices never overwrite each other. */
export function saveLocal(part: LocalFile) {
  writeAtomic(LOCAL_FILE, JSON.stringify({ ...loadLocal(), ...part }, null, 2));
}

export function loadLocalList(): LocalItem[] {
  return loadLocal().shopping ?? [];
}

export function saveLocalList(items: LocalItem[]) {
  saveLocal({ shopping: items });
}

// ---------- Photo frame ----------

export const PHOTO_DIR = join(DATA_DIR, "photos");
const PHOTO_NAME = /^[a-z0-9-]{1,40}\.(jpe?g|png|webp)$/i;

export function listPhotos(): string[] {
  try {
    return readdirSync(PHOTO_DIR).filter((f) => PHOTO_NAME.test(f)).sort();
  } catch {
    return [];
  }
}

export function savePhoto(name: string, data: Buffer) {
  if (!PHOTO_NAME.test(name)) throw new Error("Ogiltigt filnamn");
  if (!existsSync(PHOTO_DIR)) mkdirSync(PHOTO_DIR, { recursive: true });
  writeFileSync(join(PHOTO_DIR, name), data);
}

export function deletePhoto(name: string) {
  if (!PHOTO_NAME.test(name)) throw new Error("Ogiltigt filnamn");
  try {
    unlinkSync(join(PHOTO_DIR, name));
  } catch {
    /* already gone */
  }
}

export function photoPath(name: string): string | null {
  if (!PHOTO_NAME.test(name)) return null;
  const p = join(PHOTO_DIR, name);
  return existsSync(p) ? p : null;
}

// ---------- Paired screens ----------

/** Screens that unlocked the board with the PIN once. Only SHA-256 hashes of their tokens are stored. */
export interface PairedDevice {
  hash: string;
  name: string;
  created: string;
}

export function loadDevices(): PairedDevice[] {
  return readJson<PairedDevice[]>(DEVICES_FILE, [], Array.isArray);
}

export function saveDevices(list: PairedDevice[]) {
  writeAtomic(DEVICES_FILE, JSON.stringify(list, null, 2), 0o600);
}

// ---------- Backup ----------

/**
 * All secrets in plain text – only for an encrypted backup file. Throws if any saved
 * secret cannot be decrypted: a backup must never silently drop e.g. the PIN.
 */
export function exportSecrets(): Record<string, string> {
  const { value: all, corrupt } = secretsFile();
  if (corrupt) throw new SecretUnreadableError("secrets.json kan inte läsas");
  const out: Record<string, string> = {};
  for (const [k, blob] of Object.entries(all)) {
    try {
      out[k] = decrypt(blob);
    } catch (e) {
      throw e instanceof SecretUnreadableError ? e : new SecretUnreadableError(`hemligheten ${k} kan inte dekrypteras`);
    }
  }
  return out;
}

/**
 * Restore what a backup holds: settings, local lists and (when given) secrets.
 *
 * All-or-nothing: every new file content is prepared (secrets encrypted) before
 * anything is written, the current files are snapshotted, and if any write fails
 * the snapshot is put back – a failed restore leaves the board exactly as it was.
 * When secrets are given they replace the saved ones wholesale (a password backup
 * holds all of them); without secrets the saved ones are kept, as before.
 * Callers validate the backup's shape first (see backup.ts); the checks here are
 * a second line of defence so nothing invalid is ever written.
 */
export function importBackup(config: Config, local: LocalFile, secrets?: Record<string, string>) {
  if (!isObject(config) || !isObject(local)) throw new Error("Säkerhetskopian gick inte att läsa – ingenting har ändrats.");
  if (secrets !== undefined && (!isObject(secrets) || !Object.values(secrets).every((v) => typeof v === "string"))) {
    throw new Error("Inloggningarna i säkerhetskopian gick inte att läsa – ingenting har ändrats.");
  }

  // Prepare everything first: encryption can fail (damaged secret.key) and must
  // do so before a single file has been touched.
  const writes: { file: string; data: string; mode?: number }[] = [
    { file: CONFIG_FILE, data: JSON.stringify(config, null, 2) },
    { file: LOCAL_FILE, data: JSON.stringify(local, null, 2) },
  ];
  if (secrets) {
    const encrypted: Record<string, string> = {};
    for (const [k, v] of Object.entries(secrets)) if (v !== "") encrypted[k] = encrypt(v);
    writes.push({ file: SECRETS_FILE, data: JSON.stringify(encrypted, null, 2), mode: 0o600 });
  }
  // One step back, as with a normal config save: config.json.bak (part of the
  // transaction, so a rolled-back restore also restores the previous .bak).
  const bakFile = `${CONFIG_FILE}.bak`;
  const snapshot = (file: string): { file: string; data: Buffer | null; unreadable: boolean } => {
    try {
      return { file, data: readFileSync(file), unreadable: false };
    } catch (e) {
      return { file, data: null, unreadable: (e as NodeJS.ErrnoException).code !== "ENOENT" };
    }
  };
  const before = [...writes.map((w) => snapshot(w.file)), snapshot(bakFile)];
  const currentConfig = before[0].data;

  // A corrupt secrets.json is a reason to restore, not a blocker: keep a copy
  // aside (the snapshot above also allows rollback) and write the restored one.
  if (secrets && secretsFile().corrupt) {
    const aside = `${SECRETS_FILE}.corrupt-${new Date().toISOString().replace(/[:.]/g, "-")}`;
    try {
      copyFileSync(SECRETS_FILE, aside);
      console.error(`Familjetavla: den korrupta secrets.json sparades som ${aside} innan säkerhetskopian lästes in.`);
    } catch {
      /* the snapshot still protects rollback */
    }
  }

  const done: typeof before = [];
  try {
    if (currentConfig) {
      writeAtomic(bakFile, currentConfig);
      done.push(before[before.length - 1]);
    }
    for (let i = 0; i < writes.length; i++) {
      writeAtomic(writes[i].file, writes[i].data, writes[i].mode);
      done.push(before[i]);
    }
  } catch (e) {
    const failed: string[] = [];
    for (const snap of done.reverse()) {
      if (snap.unreadable) continue; // never successfully replaced
      try {
        if (snap.data === null) unlinkSync(snap.file);
        else writeAtomic(snap.file, snap.data, snap.file === SECRETS_FILE ? 0o600 : undefined);
      } catch {
        failed.push(snap.file);
      }
    }
    if (failed.length) console.error(`Familjetavla: återställningen misslyckades och ${failed.join(", ")} kunde inte läggas tillbaka.`);
    throw new Error("Säkerhetskopian kunde inte läsas in – de tidigare inställningarna har lagts tillbaka.", { cause: e });
  }
  for (const w of writes) reportedCorrupt.delete(w.file);
  cached = null;
}

import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { z } from "zod";
import { exportSecrets, importBackup, loadConfig, loadLocal } from "./store.js";
import type { Config } from "./types.js";
import { VERSION } from "./version.js";

/**
 * A backup file of the board's settings (people, calendars, care schedules, choices) and local lists.
 * Passwords and tokens only come along when a backup password is given, and then encrypted with it
 * (scrypt + AES-256-GCM) – the file alone never reveals them.
 *
 * Restore validates the whole file – settings, local lists and the decrypted secrets –
 * before anything is written, and importBackup then applies it all-or-nothing. Unknown
 * fields are kept (a backup from a newer version restores on an older one), but every
 * known field must have the shape the board expects.
 */
export interface BackupFile {
  app: "familjetavla";
  version: string;
  created: string;
  config: Config;
  local: ReturnType<typeof loadLocal>;
  /** "salt.iv.tag.data" (base64), only with a backup password. */
  secrets?: string;
}

const derive = (password: string, salt: Buffer) => scryptSync(password, salt, 32, { N: 16384, r: 8, p: 1 });

export function makeBackup(password?: string, now = new Date()): BackupFile {
  const file: BackupFile = { app: "familjetavla", version: VERSION, created: now.toISOString(), config: loadConfig(), local: loadLocal() };
  if (password) {
    const salt = randomBytes(16);
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", derive(password, salt), iv);
    const enc = Buffer.concat([cipher.update(JSON.stringify(exportSecrets()), "utf8"), cipher.final()]);
    file.secrets = [salt, iv, cipher.getAuthTag(), enc].map((b) => b.toString("base64")).join(".");
  }
  return file;
}

// ---------- Validation (everything is checked before anything is written) ----------

const ID = /^[a-z0-9-]{1,40}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const str = (max: number) => z.string().max(max);
const strRecord = (max: number) => z.record(str(max));

/** Structural check of the settings; the HTTP route additionally runs the full config schema. */
const configSchema = z
  .object({
    version: z.literal(1).optional(),
    setupComplete: z.boolean().optional(),
    household: z.object({ name: str(200).optional() }).passthrough().optional(),
    people: z.array(z.object({ id: z.string().regex(ID), name: str(200) }).passthrough()).max(100),
    calendars: z.array(z.object({ id: z.string().regex(ID) }).passthrough()).max(200).optional(),
    integrations: z.array(z.object({ id: z.string().regex(ID), provider: str(100) }).passthrough()).max(100).optional(),
    shopping: z.object({}).passthrough().optional(),
    electricity: z.object({}).passthrough().optional(),
    ha: z.object({}).passthrough().optional(),
    schedules: z.array(z.object({}).passthrough()).max(200).optional(),
    entities: z.object({}).passthrough().optional(),
    dashboard: z.object({}).passthrough().optional(),
  })
  .passthrough();

const travelLeg = z.object({ mode: str(60), by: str(100).optional() }).passthrough();
const localSchema = z
  .object({
    shopping: z
      .array(
        z
          .object({
            id: str(100),
            name: str(500),
            done: z.boolean(),
            offer: z.object({ store: str(100), id: str(200) }).passthrough().optional(),
          })
          .passthrough(),
      )
      .max(5000)
      .optional(),
    sentToStore: z.record(z.object({ store: str(100), at: str(60) }).passthrough()).optional(),
    dinners: strRecord(500).optional(),
    dinnerStats: z.record(z.object({ count: z.number(), shopping: str(1000).optional(), last: str(60) }).passthrough()).optional(),
    cancelled: strRecord(60).optional(),
    volumes: z.record(z.number()).optional(),
    shelf: z.record(z.array(str(500)).max(200)).optional(),
    chores: z.array(z.object({ id: str(100), personId: str(100), title: str(500), days: z.array(z.number().int().min(1).max(7)).max(7) }).passthrough()).max(500).optional(),
    choreDone: z.record(z.array(str(100)).max(500)).optional(),
    julNice: z
      .array(z.object({ uid: str(200), summary: str(1000), status: z.enum(["needs_action", "completed"]), description: str(10000).optional() }).passthrough())
      .max(500)
      .optional(),
    updateNotified: str(60).optional(),
    travel: z.record(z.object({ to: travelLeg.optional(), home: travelLeg.optional() }).passthrough()).optional(),
    drivers: z.array(str(200)).max(200).optional(),
    newsSeen: z.array(str(500)).max(5000).optional(),
    ownEvents: z
      .array(
        z
          .object({
            id: str(100),
            date: z.string().regex(DAY),
            time: str(10).optional(),
            end: str(10).optional(),
            title: str(1000),
            personId: str(100).optional(),
            personIds: z.array(str(100)).max(50).optional(),
            note: str(2000).optional(),
          })
          .passthrough(),
      )
      .max(5000)
      .optional(),
    sick: z.record(z.array(z.string().regex(DAY)).max(1000)).optional(),
    leave: z.record(z.array(z.string().regex(DAY)).max(1000)).optional(),
  })
  .passthrough();

/** The secret keys the board itself writes (see store.ts / routes.ts). */
const SECRET_KEY = /^(ha\.token|admin\.pin|calendar\.[a-z0-9-]{1,40}\.url|feed\.[a-z0-9-]{1,40}|int\.[a-z0-9-]{1,40}\.[a-zA-Z][a-zA-Z0-9]{0,29})$/;

const secretsSchema = z
  .record(z.string().min(1).max(20000))
  .refine((s) => Object.keys(s).length <= 200, "för många hemligheter")
  .refine((s) => Object.keys(s).every((k) => SECRET_KEY.test(k)), "okänd hemlighet")
  .refine((s) => s["admin.pin"] === undefined || /^\d{4,8}$/.test(s["admin.pin"]), "ogiltig PIN");

export function restoreBackup(file: unknown, password?: string): { secrets: boolean } {
  const b = file as Partial<BackupFile> | null;
  if (!b || typeof b !== "object" || b.app !== "familjetavla" || !configSchema.safeParse(b.config).success) {
    throw new Error("Det här är ingen säkerhetskopia från Familjetavla.");
  }
  if ((b.version !== undefined && typeof b.version !== "string") || (b.created !== undefined && typeof b.created !== "string")) {
    throw new Error("Det här är ingen säkerhetskopia från Familjetavla.");
  }
  // Older backups may lack `local` entirely; when present it must be a valid local file.
  const local = b.local ?? {};
  if (!localSchema.safeParse(local).success) {
    throw new Error("Listorna i säkerhetskopian gick inte att läsa – ingenting har ändrats.");
  }

  let secrets: Record<string, string> | undefined;
  if (b.secrets !== undefined && b.secrets !== "") {
    if (typeof b.secrets !== "string") throw new Error("Inloggningarna i säkerhetskopian gick inte att läsa – ingenting har ändrats.");
    if (!password) throw new Error("Säkerhetskopian har lösenord – skriv lösenordet du valde när den sparades.");
    const parts = b.secrets.split(".").map((x) => Buffer.from(x, "base64"));
    if (parts.length !== 4 || parts[0].length !== 16 || parts[1].length !== 12 || parts[2].length !== 16 || parts[3].length === 0) {
      throw new Error("Inloggningarna i säkerhetskopian är skadade – ingenting har ändrats.");
    }
    const [salt, iv, tag, enc] = parts;
    let plain: string;
    try {
      const d = createDecipheriv("aes-256-gcm", derive(password, salt), iv);
      d.setAuthTag(tag);
      plain = Buffer.concat([d.update(enc), d.final()]).toString("utf8");
    } catch {
      throw new Error("Fel lösenord för säkerhetskopian.");
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(plain);
    } catch {
      throw new Error("Inloggningarna i säkerhetskopian gick inte att läsa – ingenting har ändrats.");
    }
    if (!secretsSchema.safeParse(parsed).success) {
      throw new Error("Inloggningarna i säkerhetskopian gick inte att läsa – ingenting har ändrats.");
    }
    secrets = parsed as Record<string, string>;
  }

  importBackup(b.config as Config, local, secrets);
  return { secrets: Boolean(secrets) };
}

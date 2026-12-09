import { createInflateRaw } from "node:zlib";

/** Turns a Word file (.docx) into a readable page for the board; the page is shown in a sandboxed frame (no scripts). */
export function isDocx(name: string, type = ""): boolean {
  return /\.docx$/i.test(name) || /wordprocessingml\.document/i.test(type);
}

/** A file name that is safe in a Content-Disposition header. */
export function safeFileName(name: string | undefined, fallback = "bilaga"): string {
  const n = (name ?? "").replace(/[\\/:*?"<>|\r\n\t]/g, "_").trim().slice(0, 120);
  return n || fallback;
}

export function downloadHeader(name: string): string {
  return `attachment; filename*=UTF-8''${encodeURIComponent(name)}`;
}

/** The converted body wrapped as a complete, plain page. */
export function docPage(body: string): string {
  return `<!doctype html><html lang="sv"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
body{font:17px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;margin:14px;color:#161a22;background:#fff;overflow-wrap:anywhere}
h1,h2,h3{line-height:1.2}table{border-collapse:collapse;max-width:100%}td,th{border:1px solid #8a92a0;padding:5px 8px;vertical-align:top}img{max-width:100%;height:auto}p{margin:.5em 0}
</style></head><body>${body}</body></html>`;
}

/**
 * Bounds for a .docx (a zip) before mammoth unpacks it. The file comes from a school
 * platform, not from the family, so a crafted archive must not be able to expand into
 * gigabytes in memory (zip bomb) on a small machine. School documents are far below
 * these limits; the route already refuses downloads over 20 MB.
 */
export const DOCX_LIMITS = {
  maxInputBytes: 20 * 1024 * 1024,
  maxEntries: 1000,
  maxEntryBytes: 32 * 1024 * 1024,
  maxTotalBytes: 64 * 1024 * 1024,
  /** Uncompressed/compressed above this (for archives that unpack to more than ratioFloorBytes) is a bomb, not a document. */
  maxRatio: 100,
  ratioFloorBytes: 10 * 1024 * 1024,
};
export type DocxLimits = typeof DOCX_LIMITS;

const invalid = () => new Error("Word-filen är skadad eller inte en riktig .docx-fil.");
const tooBig = () => new Error("Word-filen är för stor eller packar upp till för mycket data.");

interface ZipEntry {
  name: string;
  method: number;
  compressed: number;
  uncompressed: number;
  localOffset: number;
}

/** Counts what a deflate stream really expands to, aborting as soon as it passes the cap. */
function inflatedSize(data: Buffer, cap: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const stream = createInflateRaw();
    let size = 0;
    stream.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > cap) {
        stream.destroy();
        reject(tooBig());
      }
    });
    stream.on("error", () => reject(invalid()));
    stream.on("end", () => resolve(size));
    stream.end(data);
  });
}

/**
 * Validates a .docx archive before conversion: size, entry count, declared and actual
 * unpacked sizes, and compression ratio. The actual expansion is checked by inflating
 * each entry (counting, discarding), because the sizes in the zip headers can lie –
 * mammoth's unpacker would otherwise discover the real size by allocating it.
 */
export async function validateDocxArchive(buf: Buffer, overrides: Partial<DocxLimits> = {}): Promise<void> {
  const limits = { ...DOCX_LIMITS, ...overrides };
  if (buf.length > limits.maxInputBytes) throw tooBig();
  if (buf.length < 22) throw invalid();

  // End of central directory: the last record, after an optional comment of up to 64 KB.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50 && i + 22 + buf.readUInt16LE(i + 20) === buf.length) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw invalid();
  const entries = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  // Multi-disk and ZIP64 archives are far beyond a school document; refuse them outright.
  if (buf.readUInt16LE(eocd + 4) !== 0 || buf.readUInt16LE(eocd + 6) !== 0 || entries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) throw tooBig();
  if (entries > limits.maxEntries) throw tooBig();
  if (cdOffset + cdSize > eocd) throw invalid();

  const list: ZipEntry[] = [];
  let totalCompressed = 0;
  let totalUncompressed = 0;
  let pos = cdOffset;
  for (let n = 0; n < entries; n++) {
    if (pos + 46 > cdOffset + cdSize || buf.readUInt32LE(pos) !== 0x02014b50) throw invalid();
    const flags = buf.readUInt16LE(pos + 8);
    const method = buf.readUInt16LE(pos + 10);
    const compressed = buf.readUInt32LE(pos + 20);
    const uncompressed = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOffset = buf.readUInt32LE(pos + 42);
    if (pos + 46 + nameLen + extraLen + commentLen > cdOffset + cdSize) throw invalid();
    const name = buf.toString("utf8", pos + 46, pos + 46 + nameLen);
    pos += 46 + nameLen + extraLen + commentLen;

    if (flags & 0x41) throw invalid(); // encrypted
    if (method !== 0 && method !== 8) throw invalid(); // stored or deflate, as Word writes
    if (compressed === 0xffffffff || uncompressed === 0xffffffff || localOffset === 0xffffffff) throw tooBig();
    if (!name || name.startsWith("/") || name.includes("\\") || name.split("/").includes("..")) throw invalid();
    if (uncompressed > limits.maxEntryBytes) throw tooBig();
    totalCompressed += compressed;
    totalUncompressed += uncompressed;
    if (totalUncompressed > limits.maxTotalBytes) throw tooBig();
    list.push({ name, method, compressed, uncompressed, localOffset });
  }
  if (pos !== cdOffset + cdSize) throw invalid();
  if (!list.some((e) => e.name === "word/document.xml") || !list.some((e) => e.name === "[Content_Types].xml")) throw invalid();
  if (totalUncompressed > limits.ratioFloorBytes && totalUncompressed > limits.maxRatio * Math.max(1, totalCompressed)) throw tooBig();

  for (const e of list) {
    const at = e.localOffset;
    if (at + 30 > buf.length || buf.readUInt32LE(at) !== 0x04034b50) throw invalid();
    const dataStart = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28);
    const dataEnd = dataStart + e.compressed;
    if (dataEnd > buf.length) throw invalid();
    if (e.method === 0) {
      if (e.compressed !== e.uncompressed) throw invalid();
    } else if ((await inflatedSize(buf.subarray(dataStart, dataEnd), e.uncompressed)) !== e.uncompressed) {
      throw invalid();
    }
  }
}

/** The converted page is held in memory and handed to a browser; cap it like the archive. */
const MAX_HTML_CHARS = 32 * 1024 * 1024;

export async function docxToHtml(buf: Buffer): Promise<string> {
  await validateDocxArchive(buf);
  const mammoth = await import("mammoth");
  const { value } = await mammoth.convertToHtml({ buffer: buf });
  if (value.length > MAX_HTML_CHARS) throw tooBig();
  return docPage(value || "<p>Dokumentet är tomt.</p>");
}

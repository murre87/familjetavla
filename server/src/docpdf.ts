import { createHash } from "node:crypto";
import { chromium } from "playwright-core";
import { DOCX_LIMITS, docxToHtml } from "./docview.js";

/**
 * Word -> PDF with the browser that is already in the image (it is only started for the
 * moment it takes). Conversions run one at a time (small machines) with a bounded queue:
 * every waiting job holds its whole document in memory, so an unbounded queue is an
 * unbounded memory claim. The same document asked for twice joins the same job, and
 * finished PDFs are cached within both an entry and a byte budget (least recently used
 * goes first). The archive itself is validated in docxToHtml before anything unpacks it.
 */
export class ConversionQueue {
  private cache = new Map<string, Buffer>();
  private cacheBytes = 0;
  private inflight = new Map<string, Promise<Buffer>>();
  private waiting: { key: string; job: () => Promise<Buffer>; resolve: (pdf: Buffer) => void; reject: (e: unknown) => void }[] = [];
  private running = false;
  private maxWaiting: number;
  private maxCacheEntries: number;
  private maxCacheBytes: number;

  constructor(opts: { maxWaiting?: number; maxCacheEntries?: number; maxCacheBytes?: number } = {}) {
    this.maxWaiting = opts.maxWaiting ?? 4;
    this.maxCacheEntries = opts.maxCacheEntries ?? 8;
    this.maxCacheBytes = opts.maxCacheBytes ?? 32 * 1024 * 1024;
  }

  run(key: string, job: () => Promise<Buffer>): Promise<Buffer> {
    const hit = this.cache.get(key);
    if (hit) {
      this.cache.delete(key);
      this.cache.set(key, hit);
      return Promise.resolve(hit);
    }
    const joined = this.inflight.get(key);
    if (joined) return joined;
    if (this.running && this.waiting.length >= this.maxWaiting) {
      return Promise.reject(new Error("För många dokument väntar på att bli PDF just nu – försök igen om en stund."));
    }
    const promise = new Promise<Buffer>((resolve, reject) => this.waiting.push({ key, job, resolve, reject }));
    this.inflight.set(key, promise);
    this.pump();
    return promise;
  }

  private pump() {
    if (this.running) return;
    const next = this.waiting.shift();
    if (!next) return;
    this.running = true;
    Promise.resolve()
      .then(next.job)
      .then(
        (pdf) => {
          this.inflight.delete(next.key);
          this.store(next.key, pdf);
          next.resolve(pdf);
        },
        (e) => {
          this.inflight.delete(next.key);
          next.reject(e);
        },
      )
      .finally(() => {
        this.running = false;
        this.pump();
      });
  }

  private store(key: string, pdf: Buffer) {
    if (pdf.length > this.maxCacheBytes) return;
    const old = this.cache.get(key);
    if (old) this.cacheBytes -= old.length;
    this.cache.delete(key);
    this.cache.set(key, pdf);
    this.cacheBytes += pdf.length;
    while (this.cache.size > this.maxCacheEntries || this.cacheBytes > this.maxCacheBytes) {
      const oldest = this.cache.keys().next().value as string;
      this.cacheBytes -= this.cache.get(oldest)!.length;
      this.cache.delete(oldest);
    }
  }
}

const queue = new ConversionQueue();

export async function docxToPdf(buf: Buffer): Promise<Buffer> {
  if (buf.length > DOCX_LIMITS.maxInputBytes) throw new Error("Word-filen är för stor eller packar upp till för mycket data.");
  const key = createHash("sha1").update(buf).digest("hex");
  return queue.run(key, () => convert(buf));
}

/** Rejects after ms, running onTimeout (closing the browser) so a stuck page cannot hold the queue. */
export function withDeadline<T>(work: Promise<T>, ms: number, onTimeout: () => void): Promise<T> {
  let timer: NodeJS.Timeout;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      onTimeout();
      reject(new Error("Det tog för lång tid att göra PDF av dokumentet."));
    }, ms);
  });
  return Promise.race([work, deadline]).finally(() => clearTimeout(timer));
}

async function convert(buf: Buffer): Promise<Buffer> {
  const html = await docxToHtml(buf);
  const browser = process.env.BROWSER_WS_URL
    ? await chromium.connect(process.env.BROWSER_WS_URL, { timeout: 30_000 })
    : await chromium.launch({
        headless: true,
        executablePath: process.env.CHROMIUM_PATH || undefined,
        // No Chromium sandbox: the image runs as root (no USER in the Dockerfile, and the
        // HA add-on likewise), and Chromium's sandbox cannot start as root – verified:
        // launch with chromiumSandbox: true fails there, which would break PDF entirely.
        // Playwright adds --no-sandbox itself unless chromiumSandbox is true, so the flag
        // is stated here instead of as a launch argument. What bounds the risk instead:
        // the page is mammoth's plain HTML (no scripts), every network request is aborted
        // below, the archive is size/ratio-validated before conversion, conversions are
        // queued one at a time with a deadline, and the browser is closed right after.
        // With BROWSER_WS_URL the sandbox is the external browser service's business.
        chromiumSandbox: false,
        args: ["--disable-dev-shm-usage", "--disable-gpu"],
        timeout: 30_000,
      });
  try {
    const work = (async () => {
      const page = await browser.newPage();
      // The page is plain (no scripts, nothing fetched): block every network request to be sure.
      await page.route("**/*", (r) => (r.request().url().startsWith("data:") || r.request().url() === "about:blank" ? r.continue() : r.abort()));
      await page.setContent(html, { waitUntil: "load", timeout: 20_000 });
      const pdf = await page.pdf({ format: "A4", printBackground: true, margin: { top: "14mm", bottom: "14mm", left: "14mm", right: "14mm" } });
      return Buffer.from(pdf);
    })();
    return await withDeadline(work, 60_000, () => void browser.close().catch(() => {}));
  } finally {
    await browser.close().catch(() => {});
  }
}

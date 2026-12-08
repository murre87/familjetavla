import type { FastifyInstance, FastifyReply } from "fastify";
import { downloadHeader } from "./docview.js";

/**
 * Security headers for everything the board serves.
 *
 * The board is framed by Home Assistant ingress (a different origin), loads
 * Google Fonts, external offer/station/track images, jul-card videos from
 * GitHub Pages and lets the browser fetch external attachment links, so the
 * policy below is deliberately not a lock-down: it stops inline/foreign
 * script execution, plugins and base/form hijacking (the stored-XSS shapes),
 * while keeping those flows working. That is also why there is no
 * frame-ancestors/X-Frame-Options (ingress must be able to frame the board),
 * no HSTS (the board is usually plain http on the LAN) and no COOP/CORP.
 * 'wasm-unsafe-eval' is for pdf.js's wasm decoders; style 'unsafe-inline'
 * for React style props and the jul card's shadow-DOM styles.
 */
export const BOARD_CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https: http:",
  "media-src 'self' data: blob: https: http:",
  "connect-src 'self' https: http:",
  "worker-src 'self' blob:",
  "frame-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

/**
 * Content that came from outside (a school attachment, a camera/cover image
 * proxied from Home Assistant, an uploaded photo) and is served from the
 * board's own origin: sandboxed into an opaque origin with no scripts, so
 * e.g. an SVG or HTML file can never run as the board. Not used for PDFs –
 * a sandboxed CSP blocks Chrome's built-in PDF viewer; the board reads PDFs
 * with pdf.js over fetch, where the response CSP does not apply.
 */
export const EXTERNAL_CSP = "sandbox; default-src 'none'; img-src data: blob:; media-src data: blob:; style-src 'unsafe-inline'; font-src data:";

/** Headers that are safe on every response, including SSE (which writes its own head). */
export const BASE_HEADERS: Record<string, string> = {
  "x-content-type-options": "nosniff",
  // Cross-origin loads (offer images etc.) must not leak the board's URL – under
  // HA ingress the path carries the ingress token.
  "referrer-policy": "same-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
};

/**
 * Set the base headers + board CSP on every response. Registered before the
 * routes; Fastify root hooks also cover the static web bundle and the
 * not-found handler registered afterwards in index.ts. A route that set its
 * own (stricter) CSP keeps it.
 */
export function addSecurityHeaders(app: FastifyInstance) {
  app.addHook("onSend", async (_req, reply, payload) => {
    for (const [k, v] of Object.entries(BASE_HEADERS)) reply.header(k, v);
    if (!reply.getHeader("content-security-policy")) reply.header("content-security-policy", BOARD_CSP);
    return payload;
  });
}

/**
 * Types an external file may be shown inline as. Anything else (text/html,
 * XHTML, XML, script, …) is forced to a download: the board's UI only ever
 * displays pictures, PDFs and Word files inline and offers "Ladda ner" for
 * the rest, so this changes nothing there, but an attachment can no longer
 * be opened as a page on the board's origin.
 */
const INLINE_TYPES = /^(image|video|audio)\//;
export function inlineAllowed(type: string): boolean {
  const t = type.split(";")[0]!.trim().toLowerCase();
  return INLINE_TYPES.test(t) || t === "application/pdf" || t === "text/plain" || t === "application/octet-stream";
}

/**
 * Serve a file fetched from outside (the school-file route). The upstream
 * content type is kept only for inline-allowed types; the upstream
 * Content-Disposition is never passed through (its filename is untrusted) –
 * the board's own safe name is used instead.
 */
export function sendExternalFile(reply: FastifyReply, buf: Buffer, type: string, name: string, download: boolean) {
  const t = type.split(";")[0]!.trim().toLowerCase() || "application/octet-stream";
  if (download || !inlineAllowed(t)) {
    reply.header("content-disposition", downloadHeader(name));
    // A downloaded HTML/SVG file is still labelled as what it is; nosniff +
    // attachment keep the browser from rendering it on this origin.
    reply.header("content-security-policy", EXTERNAL_CSP);
    return reply.type(t).send(buf);
  }
  reply.header("content-disposition", `inline; filename*=UTF-8''${encodeURIComponent(name)}`);
  // PDF: no sandbox (see EXTERNAL_CSP) – frame-ancestors only, which does not
  // disturb the PDF viewer or pdf.js fetching the file.
  reply.header("content-security-policy", t === "application/pdf" ? "frame-ancestors 'self'" : EXTERNAL_CSP);
  return reply.type(type).send(buf);
}

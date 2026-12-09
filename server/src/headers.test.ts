import fastifyStatic from "@fastify/static";
import Fastify from "fastify";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BOARD_CSP, EXTERNAL_CSP, addSecurityHeaders, inlineAllowed, sendExternalFile } from "./headers.js";
import { registerRoutes } from "./routes.js";

describe("security headers on the board's responses", () => {
  it("sets nosniff, referrer, permissions and the board CSP on API, static and 404 alike", async () => {
    const app = Fastify();
    await registerRoutes(app);
    // The static bundle is registered after the routes in index.ts; the root
    // onSend hook must still cover it (and the not-found handler).
    const root = mkdtempSync(join(tmpdir(), "familjetavla-web-"));
    writeFileSync(join(root, "index.html"), "<!doctype html><title>Familjetavla</title>");
    await app.register(fastifyStatic, { root, prefix: "/" });
    app.setNotFoundHandler((_req, reply) => reply.code(404).send("Hittades inte"));

    for (const url of ["/api/health", "/", "/saknas.txt"]) {
      const res = await app.inject(url);
      expect(res.headers["x-content-type-options"], url).toBe("nosniff");
      expect(res.headers["referrer-policy"], url).toBe("same-origin");
      expect(res.headers["permissions-policy"], url).toContain("camera=()");
      expect(res.headers["content-security-policy"], url).toBe(BOARD_CSP);
    }
    await app.close();
  });

  it("keeps the board working: own scripts, Google Fonts, external images/media, pdf.js worker", () => {
    expect(BOARD_CSP).toContain("script-src 'self'");
    expect(BOARD_CSP).not.toContain("script-src 'self' 'unsafe-inline'");
    expect(BOARD_CSP).toContain("https://fonts.googleapis.com");
    expect(BOARD_CSP).toContain("https://fonts.gstatic.com");
    expect(BOARD_CSP).toContain("img-src 'self' data: blob: https: http:");
    expect(BOARD_CSP).toContain("media-src 'self' data: blob: https: http:");
    expect(BOARD_CSP).toContain("worker-src 'self' blob:");
    expect(BOARD_CSP).toContain("object-src 'none'");
    // HA ingress frames the board from another origin: never restrict framing.
    expect(BOARD_CSP).not.toContain("frame-ancestors");
  });
});

describe("external files served from the board's origin", () => {
  async function serve(type: string, name = "bilaga", download = false) {
    const app = Fastify();
    addSecurityHeaders(app);
    app.get("/file", async (_req, reply) => sendExternalFile(reply, Buffer.from("<script>alert(1)</script>"), type, name, download));
    const res = await app.inject("/file");
    await app.close();
    return res;
  }

  it("forces HTML/XML/script attachments to download, sandboxed and nosniff", async () => {
    for (const type of ["text/html; charset=utf-8", "application/xhtml+xml", "text/xml", "text/javascript"]) {
      const res = await serve(type, "ond.html");
      expect(res.headers["content-disposition"], type).toMatch(/^attachment;/);
      expect(res.headers["content-security-policy"], type).toBe(EXTERNAL_CSP);
      expect(res.headers["x-content-type-options"], type).toBe("nosniff");
    }
  });

  it("shows pictures (incl. SVG) inline but sandboxed, so SVG script cannot run as the board", async () => {
    for (const type of ["image/png", "image/svg+xml"]) {
      const res = await serve(type, "affisch.svg");
      expect(res.headers["content-disposition"], type).toMatch(/^inline;/);
      expect(res.headers["content-security-policy"], type).toContain("sandbox");
      expect(res.headers["content-security-policy"], type).toContain("default-src 'none'");
      expect(res.headers["x-content-type-options"], type).toBe("nosniff");
    }
  });

  it("shows PDFs inline without a sandbox (Chrome's PDF viewer) but with nosniff", async () => {
    const res = await serve("application/pdf", "veckobrev.pdf");
    expect(res.headers["content-disposition"]).toMatch(/^inline;/);
    expect(res.headers["content-security-policy"]).toBe("frame-ancestors 'self'");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["content-type"]).toContain("application/pdf");
  });

  it("downloads when asked, whatever the type, under the board's own safe name", async () => {
    const res = await serve("image/png", "bild.png", true);
    expect(res.headers["content-disposition"]).toBe("attachment; filename*=UTF-8''bild.png");
  });

  it("only allows inert types inline", () => {
    expect(inlineAllowed("image/jpeg")).toBe(true);
    expect(inlineAllowed("application/pdf")).toBe(true);
    expect(inlineAllowed("text/plain; charset=utf-8")).toBe(true);
    expect(inlineAllowed("text/html")).toBe(false);
    expect(inlineAllowed("application/json")).toBe(false);
    expect(inlineAllowed("")).toBe(false);
  });
});

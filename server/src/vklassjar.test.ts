import { afterEach, describe, expect, it, vi } from "vitest";
import { VklassJar, vklassFile, vklassLogin } from "./connectors/vklass.js";

function jarWith(setCookies: string[], from = "https://auth.vklass.se/credentials") {
  const jar = new VklassJar();
  const headers = new Headers();
  for (const sc of setCookies) headers.append("set-cookie", sc);
  jar.take(new Response(null, { headers }), from);
  return jar;
}

describe("Vklass cookie jar scoping", () => {
  it("keeps host-only cookies on their own host", () => {
    const jar = jarWith(["authonly=1; Path=/; Secure"]);
    expect(jar.headerFor("https://auth.vklass.se/credentials/signin")).toBe("authonly=1");
    expect(jar.headerFor("https://custodian.vklass.se/Home/Welcome")).toBe("");
    expect(jar.headerFor("https://evil.example/")).toBe("");
  });

  it("sends Domain cookies to subdomains, never to look-alike hosts", () => {
    const jar = jarWith(["shared=2; Domain=.vklass.se; Path=/; Secure"]);
    expect(jar.headerFor("https://custodian.vklass.se/Home/Welcome")).toBe("shared=2");
    expect(jar.headerFor("https://files.vklass.se/x.pdf")).toBe("shared=2");
    expect(jar.headerFor("https://vklass.se/")).toBe("shared=2");
    expect(jar.headerFor("https://notvklass.se/")).toBe("");
    expect(jar.headerFor("https://vklass.se.evil.example/")).toBe("");
    expect(jar.headerFor("https://evil.example/")).toBe("");
  });

  it("refuses cookies for a domain the setter is not in, and bare TLDs", () => {
    const jar = jarWith(["a=1; Domain=.evil.example; Path=/", "b=2; Domain=se; Path=/", "c=3; Domain=.custodian.vklass.se; Path=/"]);
    expect(jar.headerFor("https://evil.example/")).toBe("");
    expect(jar.headerFor("https://custodian.vklass.se/")).toBe("");
    expect(jar.headerFor("https://auth.vklass.se/")).toBe("");
  });

  it("respects Path and the default path", () => {
    const jar = jarWith(["home=1; Path=/Home; Secure"]);
    expect(jar.headerFor("https://auth.vklass.se/Home/Welcome")).toBe("home=1");
    expect(jar.headerFor("https://auth.vklass.se/HomeX")).toBe("");
    expect(jar.headerFor("https://auth.vklass.se/Events")).toBe("");
    const def = jarWith(["d=1; Secure"], "https://custodian.vklass.se/Home/Welcome");
    expect(def.headerFor("https://custodian.vklass.se/Home/News")).toBe("d=1");
    expect(def.headerFor("https://custodian.vklass.se/Events/FullCalendar")).toBe("");
  });

  it("only sends Secure cookies over https", () => {
    const jar = jarWith(["s=1; Path=/; Secure", "p=2; Path=/"]);
    expect(jar.headerFor("https://auth.vklass.se/")).toBe("s=1; p=2");
    expect(jar.headerFor("http://auth.vklass.se/")).toBe("p=2");
  });

  it("drops expired cookies and honours deletion", () => {
    const jar = jarWith(["a=1; Path=/", "b=2; Path=/; Max-Age=0", "c=3; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT"]);
    expect(jar.headerFor("https://auth.vklass.se/")).toBe("a=1");
    const headers = new Headers();
    headers.append("set-cookie", "a=gone; Path=/; Max-Age=0");
    jar.take(new Response(null, { headers }), "https://auth.vklass.se/");
    expect(jar.headerFor("https://auth.vklass.se/")).toBe("");
  });

  it("keeps same-named cookies for different hosts apart", () => {
    const jar = jarWith(["sid=auth; Path=/"]);
    const headers = new Headers();
    headers.append("set-cookie", "sid=cust; Path=/");
    jar.take(new Response(null, { headers }), "https://custodian.vklass.se/Home/Welcome");
    expect(jar.headerFor("https://auth.vklass.se/")).toBe("sid=auth");
    expect(jar.headerFor("https://custodian.vklass.se/")).toBe("sid=cust");
  });
});

describe("Vklass login and file redirects", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("carries Domain cookies auth → custodian, but nothing to another host on redirect", async () => {
    const calls: { url: string; cookie?: string }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
      calls.push({ url, cookie: (init.headers as Record<string, string>)?.cookie });
      const h = new Headers();
      if (url === "https://auth.vklass.se/credentials") {
        h.append("set-cookie", "authonly=1; Path=/; Secure");
        h.append("set-cookie", "shared=2; Domain=.vklass.se; Path=/; Secure");
        return new Response('<input name="__RequestVerificationToken" value="tok">', { headers: h });
      }
      if (url === "https://auth.vklass.se/credentials/signin") {
        h.append("set-cookie", "sso=3; Domain=.vklass.se; Path=/; Secure");
        h.set("location", "https://custodian.vklass.se/Home/Welcome");
        return new Response(null, { status: 302, headers: h });
      }
      if (url === "https://custodian.vklass.se/Home/Welcome") {
        h.append("set-cookie", "custonly=4; Path=/; Secure");
        return new Response("<html/>", { headers: h });
      }
      if (url === "https://custodian.vklass.se/File/1") {
        h.set("location", "https://evil.example/steal");
        return new Response(null, { status: 302, headers: h });
      }
      if (url === "https://evil.example/steal") return new Response("nope");
      if (url === "https://custodian.vklass.se/File/2") {
        h.set("location", "https://files.vklass.se/x.pdf");
        return new Response(null, { status: 302, headers: h });
      }
      if (url === "https://files.vklass.se/x.pdf") return new Response("%PDF");
      return new Response("?", { status: 404 });
    });

    const session = await vklassLogin("user", "pass");
    const signin = calls.find((c) => c.url.endsWith("/signin"))!;
    expect(signin.cookie).toContain("authonly=1");
    expect(signin.cookie).toContain("shared=2");
    const welcome = calls.filter((c) => c.url.endsWith("/Home/Welcome"));
    expect(welcome.length).toBeGreaterThan(0);
    for (const w of welcome) {
      expect(w.cookie).toContain("shared=2");
      expect(w.cookie).toContain("sso=3");
      expect(w.cookie).not.toContain("authonly");
    }

    await vklassFile(session, "https://custodian.vklass.se/File/1");
    const evil = calls.find((c) => c.url.startsWith("https://evil.example"))!;
    expect(evil.cookie).toBeUndefined();

    await vklassFile(session, "https://custodian.vklass.se/File/2");
    const files = calls.find((c) => c.url.startsWith("https://files.vklass.se"))!;
    expect(files.cookie).toContain("shared=2");
    expect(files.cookie).toContain("sso=3");
    expect(files.cookie).not.toContain("custonly");
    expect(files.cookie).not.toContain("authonly");
  });
});

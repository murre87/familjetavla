// Self-check on every device class: no page scroll on tablets, nothing behind the tab bar,
// no sideways overflow, no console errors, readable scale. Writes screenshots + a report.
//   node e2e/devices.mjs [url]   (default: the demo build, docs/demo/familjetavla-demo.html)
// Exit code 1 if any check fails. Screenshots in $SHOTS/devices (default e2e/shots/devices).
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright-core");
const fs = require("node:fs");
const S = `${process.env.SHOTS ?? "e2e/shots"}/devices`;
fs.mkdirSync(S, { recursive: true });
const URL = process.argv[2] ?? pathToFileURL(resolve("docs/demo/familjetavla-demo.html")).href;
const LIST = [
  ["iPad liggande", "iPad Pro 11 landscape", true],
  ["iPad stående", "iPad Pro 11", true],
  ["iPad mini stående", "iPad Mini", true],
  ["Android-platta liggande", "Galaxy Tab S4 landscape", true],
  ["Android-platta stående", "Galaxy Tab S4", true],
  ["Android-mobil", "Pixel 7", false],
  ["iPhone", "iPhone 15 Pro", false],
  ["iPhone SE", "iPhone SE (3rd gen)", false],
  ["iPhone liggande", "iPhone 15 Pro landscape", false],
  // A MagicMirror-style screen behind glass: Full HD on its side, no touch.
  ["Spegel 1080×1920", { viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, userAgent: "Mozilla/5.0 (X11; Linux aarch64) Chrome/130 Safari/537.36" }, true],
];
// PART=1/3 runs every third device (for running in parallel).
const [partNo, parts] = (process.env.PART ?? "1/1").split("/").map(Number);
const only = process.env.ONLY ? new RegExp(process.env.ONLY, "i") : null;
// One flat design in every theme and orientation (designsystem A, #118): every device is checked.
const DEVICES = LIST.filter((_, i) => i % parts === partNo - 1).filter(([n]) => !only || only.test(n));
const ROUTES = [
  ["guide-hem", "#/setup/hem"], ["guide-familj", "#/setup/familj"], ["guide-kalendrar", "#/setup/kalendrar"], ["guide-omsorg", "#/setup/familj", "care4"], ["guide-skola", "#/setup/skola"], ["guide-huset", "#/setup/huset"], ["guide-musik", "#/setup/huset", "radio"], ["guide-edlevo", "#/setup/skola", "edlevo"], ["guide-startskarm", "#/setup/visning"], ["guide-klart", "#/setup/klart"],
  ["planera", "", "plan"], ["handelse", "", "event"], ["handelse-utgar", "", "eventCancel"], ["skjuts", "#/sida/veckan", "sport"], ["uppgift", "#/sida/skolan", "task"], ["nyhet", "#/sida/skolan", "news"], ["nyhet-vecka", "#/sida/skolan", "newsadd"], ["lagg-till", "#/lagg-till"],
  ["start", ""], ["ordna", "", "arrange"], ["veckan", "#/sida/veckan"], ["kort", "#/sida/kort"], ["maten", "#/sida/maten"], ["skolan", "#/sida/skolan"], ["skolan-tider", "?lektioner=tider#/sida/skolan"], ["komihag", "#/sida/komihag"], ["komihag-nyhet", "#/sida/komihag", "reminderNews"], ["inkop", "#/sida/inkop"], ["hososs", "#/sida/hososs"], ["energi", "#/flik/energy"], ["bil", "#/flik/cars"], ["ljus", "#/flik/lights"], ["musik", "#/flik/music"], ["musik-ovriga", "#/flik/music", "otherStations"], ["musik-spotify", "#/flik/music", "library"], ["musik-poddar", "#/flik/music", "podcasts"], ["musik-spellista", "#/flik/music", "playlist"], ["musik-utan-ma", "?utan-ma#/flik/music", "noAssistant"], ["sakerhet", "#/flik/security"], ["sakerhet-kamera", "#/flik/security", "bigCamera"], ["hushall", "#/flik/household"], ["jul", "#/flik/jul"], ["eink-start", "?tema=eink"], ["eink-veckan", "?tema=eink#/sida/veckan"], ["eink-ljus", "?tema=eink#/flik/lights"], ["spegel-start", "?tema=spegel"]];
// ROUTES_ONLY=ljus,uppgift checks just those views (quick local runs).
const routeOnly = process.env.ROUTES_ONLY?.split(",");
if (routeOnly) ROUTES.splice(0, ROUTES.length, ...ROUTES.filter(([r]) => routeOnly.includes(r)));
const report = [];
const line = (row) => {
  if (row.issues.length || row.more?.length) console.log(`${row.issues.length ? "FEL " : "obs "} ${row.device} · ${row.route}: ${row.issues.join("; ")} ${row.more?.length ? `[knappar: ${row.more.join(" / ")}]` : ""}`);
};
// THEME=ljust|mörkt runs only that theme (half the time, for quick checks).
for (const [theme, clock] of [["ljust", "2026-10-18T16:00:00+02:00"], ["mörkt", "2026-10-18T20:30:00+02:00"]].filter(([t]) => !process.env.THEME || process.env.THEME === t))
for (const [name0, dev, tablet] of DEVICES) {
  const name = `${name0} ${theme}`;
  const d = typeof dev === "string" ? devices[dev] : dev;
  // A fresh browser per device keeps memory in check over 300 views.
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  const ctx = await b.newContext({ ...d, locale: "sv-SE", timezoneId: "Europe/Stockholm" });
  const p = await ctx.newPage();
  // SCALE=0.6|1|1.3 runs everything at that "Storlek" setting (60–130 %): nothing may cover anything or scroll at any of them.
  if (process.env.SCALE) await p.addInitScript((v) => { try { localStorage.setItem("familjetavla.uiscale", v); } catch {} }, process.env.SCALE);
  const errors = [];
  let at = "";
  p.on("pageerror", (e) => errors.push(`${e.message} (${at}) ${(e.stack ?? "").split("\n")[1]?.trim() ?? ""}`));
  p.on("console", (m) => m.type() === "error" && errors.push(`${m.text()} (${at}) ${m.location().url?.slice(-40)}:${m.location().lineNumber}`));
  await p.clock.install({ time: new Date(clock) });
  const slug = name.replace(/[^a-zåäö]+/gi, "-").toLowerCase();
  for (const [r, hash, open] of ROUTES) {
   try {
    at = r;
    await p.goto("about:blank");
    const target = hash;
    await p.goto(URL + target);
    // Measure like a real board: the demo's extra header buttons don't exist there.
    await p.addStyleTag({ content: ".demo-only{display:none!important}" });
    await p.waitForTimeout(1400);
    if (open === "plan") await p.getByRole("button", { name: /Planera/ }).first().click();
    if (open === "event") await p.locator(".now-item, .hf-row").first().click();
    if (open === "edlevo") {
      await p.getByRole("button", { name: /Har ni Edlevo/ }).click();
      await p.locator(".edlevo-help").scrollIntoViewIfNeeded();
    }
    if (open === "sport") {
      await p.locator(".event, .wk-evt", { hasText: "F14" }).first().click();
      await p.locator(".event-text").scrollIntoViewIfNeeded();
    }
    if (open === "care4") {
      await p.locator(".care-box").first().locator("label.field", { has: p.locator("span", { hasText: /^Schema$/ }) }).locator("select").selectOption("4");
      await p.locator(".care-box").first().scrollIntoViewIfNeeded();
    }
    if (open === "news" || open === "newsadd") {
      await p.locator(".news-strip").first().click();
      await p.waitForTimeout(300);
      if (await p.locator(".news-row").count()) await p.locator(".news-row").first().click();
      await p.waitForTimeout(400);
      if (open === "newsadd") {
        await p.getByRole("button", { name: /Lägg i veckan/ }).click();
        await p.locator(".news-add").scrollIntoViewIfNeeded();
      }
    }
    if (open === "radio") {
      await p.getByLabel("Sök radiokanal").fill("P4");
      await p.getByRole("button", { name: "Sök", exact: true }).click();
      await p.locator(".station-hits").scrollIntoViewIfNeeded();
    }
    if (open === "arrange") {
      // Ordna startsidan from the Aa sheet (the puzzle with arrows and widths);
      // on narrow screens Aa is hidden, so hold a box and take its arrange button.
      const aa = p.getByRole("button", { name: /Skärm: storlek/ }).first();
      if (await aa.isVisible().catch(() => false)) {
        await aa.click();
        await p.getByRole("button", { name: /Ordna startsidan/ }).first().click();
      } else {
        const flytta = p.getByRole("button", { name: /Flytta och ändra storlek/ }).first();
        for (let i = 0; i < 3 && !(await flytta.isVisible().catch(() => false)); i++) {
          const box = p.locator(".hf [data-box]").first();
          await box.scrollIntoViewIfNeeded();
          const b = await box.boundingBox();
          await p.mouse.move(b.x + b.width / 2, Math.max(b.y, 0) + 20);
          await p.mouse.down();
          // The page clock is fake: run it so the long-press timer fires.
          await p.clock.runFor(1000);
          await p.mouse.up();
          await p.waitForTimeout(400);
        }
        // Let the sheet's entrance animation finish (fake clock), then click.
        await p.clock.runFor(600);
        await flytta.click();
        await p.clock.runFor(500);
      }
      await p.locator(".arr-bar").waitFor();
      const card = p.locator(".hf [data-box]").first();
      await card.scrollIntoViewIfNeeded();
      // On a phone, look at the whole list like a person scrolling down it.
      if (!tablet) await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    }
    if (open === "otherStations") {
      await p.getByRole("button", { name: /Fler kanaler/ }).click();
      await p.getByRole("radio", { name: "Övriga" }).click();
      await p.locator(".station-row").first().waitFor();
      // On a phone the list is further down: scroll there like a person would.
      await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    }
    if (open === "playlist") {
      await p.getByRole("tab", { name: /Spotify|Bibliotek/ }).click();
      // The board remembers the shelf open last (Poddar from the view before): pick the playlists.
      await p.getByRole("tab", { name: "Spellistor", exact: true }).click();
      await p.locator(".cover").first().click();
      await p.locator(".track-row").first().waitFor();
      await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    }
    if (open === "library" || open === "podcasts") {
      await p.getByRole("tab", { name: /Spotify|Bibliotek/ }).click();
      await p.getByRole("tab", { name: open === "podcasts" ? "Poddar" : "Hem", exact: true }).click();
      await p.locator(".cover").first().waitFor();
      await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    }
    if (open === "noAssistant") {
      await p.getByRole("tab", { name: /Spotify|Bibliotek/ }).click();
      await p.locator(".lib-setup .btn").first().waitFor();
      await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    }
    if (open === "eventCancel") {
      await p.locator(".event, .wk-evt, .men-box:not(.men-school):not(.men-task)").first().click();
      await p.getByRole("button", { name: "Utgår" }).click();
    }
    if (open === "reminderNews") await p.locator(".reminder-link").first().click();
    if (open === "bigCamera") {
      await p.locator(".camera").first().click();
      // On a phone, look at the whole page like a person scrolling down it.
      if (!tablet) await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    }
    if (open === "task") await p.locator(".task-row", { hasText: "Prov i NO" }).first().click();
    if (open) await p.waitForTimeout(600);
    if (!tablet && !open && !hash.startsWith("#/setup")) await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await p.waitForTimeout(300);
    const m = await p.evaluate((tablet) => {
      const de = document.documentElement;
      // The page can be zoomed as a whole (skärmstorlek): scroll sizes are then in the page's own pixels, the window's in screen pixels.
      const pageZoom = parseFloat(getComputedStyle(de).zoom) || 1;
      const out = { covered: [], overlap: [], cut: [], more: [...document.querySelectorAll(".fit-more")].map((m) => m.textContent.trim()), pageScroll: Math.round(de.scrollHeight * pageZoom - window.innerHeight), sideways: Math.round(de.scrollWidth * pageZoom - window.innerWidth), behind: [], overflow: [], scales: [], small: 0 };
      const bar = document.querySelector(".tabbar")?.getBoundingClientRect();
      // Mobil/surfplatta: datumet får aldrig klippas eller rinna in under
      // Inställningar-pillen (0.38.0 på riktig telefon), och bottennavet ska
      // sitta fäst mot bottenkanten utan glipa där innehåll skymtar fram.
      if (matchMedia("(max-width: 639px), (min-width: 640px) and (max-width: 1366px) and (pointer: coarse)").matches) {
        const date = document.querySelector(".board-date");
        const settings = document.querySelector(".header-settings");
        if (date && date.scrollWidth > date.clientWidth + 1) out.cut.push(`datumet "${date.textContent.trim()}" klipps (${date.scrollWidth}>${date.clientWidth}px)`);
        if (date && settings) {
          const dr = date.getBoundingClientRect(), sr = settings.getBoundingClientRect();
          if (dr.right > sr.left + 1 && dr.bottom > sr.top && dr.top < sr.bottom) out.overlap.push(`datumet under Inställningar-pillen`);
        }
        if (bar && bar.bottom < innerHeight - 1) out.behind.push(`glipa ${Math.round(innerHeight - bar.bottom)}px under flikraden`);
      }
      const overlay = document.querySelector(".overlay");
      if (bar && overlay) {
        // A sheet must lie on top of the tab bar, not under it.
        const hit = document.elementFromPoint(bar.left + bar.width / 2, bar.top + bar.height / 2);
        if (hit && !hit.closest(".overlay")) out.behind.push("rutan ligger under flikraden");
      } else if (bar) {
        // Visible content (cards, events, lessons, buttons) that sits under the floating tab bar.
        for (const el of document.querySelectorAll(".board .card, .board .event, .board .lesson, .board .btn, .board h2")) {
          if (el.closest(".tabbar")) continue;
          const r = el.getBoundingClientRect();
          if (r.height === 0) continue;
          // Ignore what is clipped away by a fit area (not visible) – check the visible part only.
          const clip = el.closest(".fit")?.getBoundingClientRect();
          const bottom = clip ? Math.min(r.bottom, clip.bottom) : r.bottom;
          const top = clip ? Math.max(r.top, clip.top) : r.top;
          if (bottom - top < 4) continue;
          if (bottom > bar.top + 2 && top < bar.bottom && r.right > bar.left && r.left < bar.right) out.behind.push((el.textContent || el.className).trim().slice(0, 30));
        }
      }
      // Text checks: every visible piece of text must be on top (not covered), not overlap other
      // text, and not be cut by the edge of its card. Ellipsis (…) on purpose is fine.
      const texts = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (!n.textContent.trim()) continue;
        const el = n.parentElement;
        if (!el || el.closest("svg, script, style, .sky, [aria-hidden=true], .fit-more")) continue;
        // With a sheet open, the board behind it is meant to be covered: check the sheet only.
        if (document.querySelector(".overlay") && !el.closest(".overlay")) continue;
        // Inside a closed <details> or otherwise not rendered.
        if (el.checkVisibility && !el.checkVisibility()) continue;
        const cs = getComputedStyle(el);
        if (cs.visibility === "hidden" || Number(cs.opacity) === 0) continue;
        const range = document.createRange();
        range.selectNodeContents(n);
        for (let r of range.getClientRects()) {
          if (r.width < 2 || r.height < 2) continue;
          // A text that is only a sliver inside the screen (a fraction of a pixel after scrolling) counts as outside: its centre cannot be probed.
          if (r.bottom < 2 || r.top > innerHeight - 2 || r.right < 2 || r.left > innerWidth - 2) continue;
          // Mostly scrolled past the top or bottom edge (a big number with only its foot showing): what is probed there is the
          // next line, not something covering it.
          if (Math.min(r.bottom, innerHeight) - Math.max(r.top, 0) < r.height / 3) continue;
          // A radio station's scrolling text slides on purpose; screen-reader-only text is not meant to be seen.
          if (el.closest(".ticker, .sr-only")) continue;
          // Hidden by a fit area or a scroll box? Then it is not shown – skip.
          let clipped = false;
          for (let a = el; a && a !== document.body; a = a.parentElement) {
            const s2 = getComputedStyle(a);
            if (s2.display === "none") { clipped = true; break; }
            if (s2.overflowY !== "visible" || s2.overflowX !== "visible") {
              const cr = a.getBoundingClientRect();
              if (r.bottom <= cr.top + 1 || r.top >= cr.bottom - 1 || r.right <= cr.left + 1 || r.left >= cr.right - 1) { clipped = true; break; }
              // Partly outside its box (cut text) – unless that box shows an ellipsis on purpose.
              const cut = r.bottom > cr.bottom + 2 || r.top < cr.top - 2 || ((r.right > cr.right + 2 || r.left < cr.left - 2) && s2.textOverflow !== "ellipsis" && cs.textOverflow !== "ellipsis");
              const scroller = s2.overflowY === "auto" || s2.overflowY === "scroll";
              if (cut && !scroller && !a.classList.contains("fit") && !el.closest(".arr-bar, .arr-tools, .arr-title")) out.cut.push(`${n.textContent.trim().slice(0, 24)} i ${String(a.className?.baseVal ?? a.className ?? "").split(" ").filter(Boolean).slice(0, 2).join(".") || a.tagName.toLowerCase()}`);
              // Inside a scroll box the rest is reached by scrolling: the boxes around it do not cut it.
              if (scroller) break;
            }
          }
          if (clipped) continue;
          // What is actually visible: the part of the text inside every clipping box (ellipsis, line clamp).
          for (let a = el; a && a !== document.body; a = a.parentElement) {
            const s3 = getComputedStyle(a);
            if (s3.overflowX === "visible" && s3.overflowY === "visible") continue;
            const cr = a.getBoundingClientRect();
            r = new DOMRect(Math.max(r.left, cr.left), Math.max(r.top, cr.top), Math.max(0, Math.min(r.right, cr.right) - Math.max(r.left, cr.left)), Math.max(0, Math.min(r.bottom, cr.bottom) - Math.max(r.top, cr.top)));
          }
          if (r.width < 2 || r.height < 2) continue;
          // Line boxes are taller than the letters (big numbers especially): compare the middle of the line.
          const pad = r.height * 0.22;
          texts.push({ el, r: { left: r.left, right: r.right, width: r.width, top: r.top + pad, bottom: r.bottom - pad, height: r.height - 2 * pad }, t: n.textContent.trim().slice(0, 24) });
        }
      }
      for (const { el, r, t } of texts) {
        const x = Math.min(Math.max(r.left + r.width / 2, 1), innerWidth - 2);
        const y = Math.min(Math.max(r.top + r.height / 2, 1), innerHeight - 2);
        const top = document.elementFromPoint(x, y);
        // The arrange bar floats over the header on purpose (no box is hidden by it).
        if (top && top !== el && !el.contains(top) && !top.contains(el) && !top.closest(".arr-bar, .arr-cover, .arr-tools, .arr-title")) {
          const what = top.closest(".tabbar") ? "flikraden" : top.closest(".overlay, .sheet") ? "en ruta" : (top.className?.baseVal ?? top.className ?? top.tagName).toString().split(" ")[0];
          if (!el.closest(".overlay") || top.closest(".overlay")) out.covered.push(`"${t}" under ${what}`);
        }
      }
      for (let i = 0; i < texts.length; i++) {
        for (let j = i + 1; j < texts.length; j++) {
          const A = texts[i], B = texts[j];
          if (A.el === B.el || A.el.contains(B.el) || B.el.contains(A.el)) continue;
          // Arrange controls (the floating bar, a box's move/width tools) lie over the board on purpose.
          if (A.el.closest(".arr-bar, .arr-tools, .arr-title") || B.el.closest(".arr-bar, .arr-tools, .arr-title")) continue;
          const w = Math.min(A.r.right, B.r.right) - Math.max(A.r.left, B.r.left);
          const h = Math.min(A.r.bottom, B.r.bottom) - Math.max(A.r.top, B.r.top);
          if (w > 3 && h > 3 && w * h > 0.25 * Math.min(A.r.width * A.r.height, B.r.width * B.r.height)) out.overlap.push(`"${A.t}" / "${B.t}"`);
        }
      }
      // Tabs and pages scroll at full size instead of shrinking (the shrunk text was
      // unreadable), so their overflow is the intended scrolling, not a fault.
      // The same goes for the start page's boxes: the week never shrinks and the boxes at the top stop at 85 %; they scroll.
      for (const f of document.querySelectorAll(".fit")) {
        const z = Number(f.firstElementChild?.style.zoom || 1);
        out.scales.push(Math.round(z * 100));
        // Julkortet (Nordpol) staplar sina delar i stående läge och är byggt för att rullas, så fliken Jul rullar.
        const julScrolls = f.classList.contains("tab-body") && Boolean(document.querySelector(".jul-page"));
        const scrollsByDesign = julScrolls || f.classList.contains("detail-body") || f.classList.contains("tab-body") || f.classList.contains("week-body") || f.classList.contains("hf-fit");
        if (f.classList.contains("fit-overflow") && !scrollsByDesign) out.overflow.push(f.className.replace("fit", "").trim());
      }
      for (const btn of document.querySelectorAll("button, a.btn")) {
        const r = btn.getBoundingClientRect();
        if (r.width && r.height && r.height < 32 && r.top < window.innerHeight && r.bottom > 0) out.small++;
      }
      return out;
    }, tablet);
    await p.screenshot({ path: `${S}/${slug}-${r}.png` });
    const issues = [];
    if (tablet && !r.startsWith("guide") && m.pageScroll > 2) issues.push(`sidan scrollar ${m.pageScroll}px`);
    if (m.sideways > 2) issues.push(`sticker ut ${m.sideways}px åt sidan`);
    if (m.behind.length) issues.push(`bakom flikraden: ${[...new Set(m.behind)].slice(0, 3).join(" | ")}`);
    if (m.covered.length) issues.push(`täckt text: ${[...new Set(m.covered)].slice(0, 4).join(" | ")}`);
    if (m.overlap.length) issues.push(`text på text: ${[...new Set(m.overlap)].slice(0, 4).join(" | ")}`);
    if (m.cut.length) issues.push(`kapad text: ${[...new Set(m.cut)].slice(0, 4).join(" | ")}`);
    // "Alla kort" and "Kommande 7 dagar" are the show-everything pages: scrolling there is allowed as a last resort.
    // By the page (hash), not the route's name: "skjuts" is the week page with a sheet open.
    if (tablet && m.overflow.length && !/#\/sida\/(kort|veckan)\b/.test(hash)) issues.push(`ryms inte ens på 60 %: ${m.overflow.join(", ")}`);
    const minScale = m.scales.length ? Math.min(...m.scales) : 100;
    const row = { device: name, route: r, issues, minScale, small: m.small, more: m.more };
    report.push(row);
    line(row);
   } catch (e) {
    const row = { device: name, route: r, issues: [`kunde inte provas: ${e.message.split("\n")[0]}`], minScale: 100 };
    report.push(row);
    line(row);
   }
  }
  const crow = { device: name, route: "konsol", issues: errors.slice(0, 3), minScale: 100, small: 0 };
  report.push(crow);
  line(crow);
  await ctx.close();
  await b.close();
}
fs.writeFileSync(`${S}/report-${partNo}.json`, JSON.stringify(report, null, 1));
const bad = report.filter((r) => r.issues.length).length;
console.log(`\n${report.length} kontroller, ${bad} med fel`);
if (bad) process.exit(1);

// Sheets are modal dialogs: this checks them with a keyboard alone, in a real
// browser, against the demo build. Focus starts on the sheet, Tab cycles
// inside it, Escape closes only the topmost sheet, and closing hands focus
// back to whatever opened it.
//   npm run build:demo -w web && node e2e/dialogs.mjs [url]
// Exit code 1 if any check fails.
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");

const URL = process.argv[2] ?? pathToFileURL(resolve("docs/demo/familjetavla-demo.html")).href;
let failures = 0;
const check = (name, ok, extra = "") => {
  console.log(`${ok ? "ok  " : "FEL "} ${name}${extra ? ` (${extra})` : ""}`);
  if (!ok) failures++;
};

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 }, locale: "sv-SE", timezoneId: "Europe/Stockholm" });
const p = await ctx.newPage();
await p.clock.install({ time: new Date("2026-10-18T16:00:00+02:00") });
await p.goto(URL);
await p.addStyleTag({ content: ".demo-only{display:none!important}" });
await p.waitForTimeout(1400);

const focused = () =>
  p.evaluate(() => {
    const el = document.activeElement;
    return {
      label: el?.getAttribute?.("aria-label") ?? el?.textContent?.trim().slice(0, 40) ?? "",
      role: el?.getAttribute?.("role") ?? "",
      inDialog: Boolean(el?.closest?.('[role="dialog"], [role="alertdialog"]')),
      isDialog: el?.getAttribute?.("role") === "dialog" || el?.getAttribute?.("role") === "alertdialog",
    };
  });

// --- The Aa ("Skärm") sheet, opened from the keyboard ---
const aa = p.getByRole("button", { name: /Skärm: storlek/ });
await aa.focus();
await p.keyboard.press("Enter");
const scale = p.getByRole("dialog", { name: "Skärm" });
await scale.waitFor();
check("Skärm-bladet är aria-modal", (await scale.getAttribute("aria-modal")) === "true");
let f = await focused();
check("fokus börjar på bladet självt", f.isDialog && f.label === "Skärm", f.label);

// Shift+Tab from the sheet goes to its last control; Tab wraps to the first.
await p.keyboard.press("Shift+Tab");
const last = await focused();
check("Shift+Tab från bladet landar i bladet", last.inDialog && !last.isDialog, last.label);
await p.keyboard.press("Tab");
f = await focused();
check("Tab från sista kontrollen virar till första", f.inDialog && f.label !== last.label, f.label);

// Tabbing through everything never leaves the sheet.
const count = await scale.evaluate(
  (el) => el.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])').length,
);
let escaped = false;
for (let i = 0; i < count + 2; i++) {
  await p.keyboard.press("Tab");
  if (!(await focused()).inDialog) escaped = true;
}
check(`Tab (${count + 2} tryck) lämnar aldrig bladet`, !escaped);

// --- A sheet opened from inside the sheet: Escape closes only that one ---
const boxButton = scale.locator(".boxes-row .seg-btns button").first();
const boxName = (await boxButton.textContent()).trim();
await boxButton.focus();
await p.keyboard.press("Enter");
const box = p.getByRole("dialog", { name: `Inställningar för ${boxName}` });
await box.waitFor();
f = await focused();
check("det inre bladet får fokus", f.isDialog && f.label === `Inställningar för ${boxName}`, f.label);
await p.keyboard.press("Escape");
await box.waitFor({ state: "detached" });
check("Escape stänger bara det inre bladet", await scale.isVisible());
f = await focused();
check("fokus tillbaka till knappen i det yttre bladet", f.inDialog && f.label === boxName, f.label);

await p.keyboard.press("Escape");
await scale.waitFor({ state: "detached" });
f = await focused();
check("Escape stänger bladet och fokus återgår till Aa-knappen", !f.inDialog && /Skärm: storlek/.test(f.label), f.label);

// --- Planera veckan: same behaviour from another opener ---
const plan = p.getByRole("button", { name: /Planera/ }).first();
await plan.focus();
await p.keyboard.press("Enter");
const planSheet = p.getByRole("dialog", { name: "Planera veckan" });
await planSheet.waitFor();
f = await focused();
check("Planera-bladet får fokus", f.isDialog && f.label === "Planera veckan", f.label);
await p.keyboard.press("Escape");
await planSheet.waitFor({ state: "detached" });
f = await focused();
check("fokus återgår till Planera-knappen", !f.inDialog && /Planera/.test(f.label), f.label);

await browser.close();
console.log(failures ? `\n${failures} fel` : "\nAlla dialogkoller ok");
process.exit(failures ? 1 : 0);

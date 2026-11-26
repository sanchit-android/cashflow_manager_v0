// Visual QA: screenshots of the live demo in every theme at three sizes, saved to qa/ (gitignored).
// One-time setup:  npm i -D playwright && npx playwright install chromium
// Run:             node scripts/shots.mjs [base-url]      (default http://127.0.0.1:8000)
// Check each shot against the Home rules in the visual & UX plan: entry row visible without scrolling at 1440×900,
// no figure shown twice, no red in the first week unless the month is heading below zero, numbers in tabular sans.
import { mkdir } from "node:fs/promises";

let chromium;
try { ({ chromium } = await import("playwright")); }
catch { console.error("Playwright isn't installed. Run: npm i -D playwright && npx playwright install chromium"); process.exit(1); }

const base = (process.argv[2] || "http://127.0.0.1:8000").replace(/\/$/, "");
const THEMES = ["sky", "retro", "coffee", "moss", "sea"];
const SIZES = [[1440, 900], [1280, 720], [390, 844]];
await mkdir("qa", { recursive: true });
const browser = await chromium.launch();
for (const [w, h] of SIZES) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  for (const t of THEMES) {
    await page.addInitScript((theme) => { try { localStorage.setItem("theme", theme); localStorage.setItem("motion", "none"); } catch (e) {} }, t);
    await page.goto(`${base}/app?demo=1`, { waitUntil: "networkidle" });
    await page.waitForSelector(".hero-l, .ck-main", { timeout: 15000 }).catch(() => {});
    await page.screenshot({ path: `qa/home-${t}-${w}x${h}.png` });
    console.log(`qa/home-${t}-${w}x${h}.png`);
  }
  await page.close();
}
await browser.close();

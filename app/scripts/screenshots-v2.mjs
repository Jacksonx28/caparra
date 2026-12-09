// Screenshots for the hero film rebuild (Day 4 animation pass).
// Captures the pinned hero at the four beats plus two in-between frames
// (the coin-flight crossfade into the pool, and the pool frame full) at
// phone and desktop widths, into prep/design-shots-v2/.
// Until the generated frames land in public/hero/, the shots show the
// pine poster panel in the same frame; that is expected and logged.
import puppeteer from "puppeteer";
import fs from "node:fs";

const OUT = "/home/hatch/workspace/superteam-long-tail/prep/design-shots-v2";
const BASE = "http://localhost:3000";
fs.mkdirSync(OUT, { recursive: true });

const browser = await puppeteer.launch({ args: ["--no-sandbox", "--disable-setuid-sandbox"] });

// progress -> file name. Beats are centred in their caption ranges; the two
// extras sit on the frame 2 to 3 crossfade (the coin's flight into the pool)
// and inside frame 3 (the pool, full).
const STOPS = [
  [0.14, "hero-beat1-quote"],
  [0.4, "hero-beat2-paid"],
  [0.53, "hero-mid-coin-flight"],
  [0.65, "hero-beat3-keeper"],
  [0.72, "hero-pool-filling"],
  [0.92, "hero-beat4-topup"],
];

async function shot(width, height, suffix) {
  const page = await browser.newPage();
  await page.setViewport({ width, height });
  await page.goto(BASE + "/", { waitUntil: "networkidle2", timeout: 90000 });
  await new Promise((r) => setTimeout(r, 3000));
  for (const [p, name] of STOPS) {
    await page.evaluate((prog) => {
      const s = document.querySelector("[data-hero]");
      const y = s.offsetTop + prog * (s.offsetHeight - window.innerHeight);
      window.scrollTo(0, y);
    }, p);
    await new Promise((r) => setTimeout(r, 1100));
    await page.screenshot({ path: `${OUT}/${name}-${suffix}.png` });
    console.log("shot", name, suffix);
  }
  // the real week chart section, just under the hero
  await page.evaluate(() => {
    const els = [...document.querySelectorAll("section")];
    const target = els.find((s) => s.getAttribute("aria-label") === "The real SOL NGN week");
    target?.scrollIntoView();
  });
  await new Promise((r) => setTimeout(r, 1500));
  await page.screenshot({ path: `${OUT}/rate-week-${suffix}.png` });
  console.log("shot rate-week", suffix);
  await page.close();
}

await shot(390, 844, "390");
await shot(1280, 800, "1280");
await browser.close();
console.log("all done");

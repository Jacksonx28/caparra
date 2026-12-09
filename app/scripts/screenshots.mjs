import puppeteer from "puppeteer";
import fs from "node:fs";

const OUT = "/home/hatch/workspace/superteam-long-tail/prep/design-shots";
const BASE = "http://localhost:3000";
const SETTLED = "CTYbz6f4ujtdRpZJz9VRT91aVMKLL74omasxfvbDMKLz";
const NEWQUOTE = "7y1J2wqTdtaoKEXFGRCRhDdFU1Tc7myVgfMYc8Eo4dRW";
fs.mkdirSync(OUT, { recursive: true });

const browser = await puppeteer.launch({ args: ["--no-sandbox", "--disable-setuid-sandbox"] });

async function shot(width, height, suffix) {
  const page = await browser.newPage();
  await page.setViewport({ width, height });
  const go = async (path) => {
    await page.goto(BASE + path, { waitUntil: "networkidle2", timeout: 90000 });
    await new Promise((r) => setTimeout(r, 3500));
  };
  const snap = async (name) => {
    await page.screenshot({ path: `${OUT}/${name}-${suffix}.png` });
    console.log("shot", name, suffix);
  };
  await go("/");
  await snap("home-hero-top");
  await page.evaluate(() => window.scrollTo(0, 3.2 * window.innerHeight * 0.62));
  await new Promise((r) => setTimeout(r, 900));
  await snap("home-hero-dip");
  await page.evaluate(() => window.scrollTo(0, 3.2 * window.innerHeight * 0.96));
  await new Promise((r) => setTimeout(r, 900));
  await snap("home-hero-end");
  await page.evaluate(() => {
    const els = [...document.querySelectorAll("section")];
    const target = els.find((s) => s.getAttribute("aria-label") === "Create a payment link");
    target?.scrollIntoView();
  });
  await new Promise((r) => setTimeout(r, 900));
  await snap("checkout");
  await go(`/pay/${NEWQUOTE}`);
  await snap("pay");
  await go("/receipts");
  await snap("receipts");
  await go(`/receipts/${SETTLED}`);
  await snap("receipt-detail");
  await go("/pool");
  await snap("pool");
  await page.close();
}

await shot(390, 844, "390");
await shot(1280, 800, "1280");
await browser.close();
console.log("all done");

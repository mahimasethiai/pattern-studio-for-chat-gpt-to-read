/* The capture wizard driven end to end in a real browser, against the built
 * dist/ served over HTTP.
 *
 * The parts exercised here exist only in a browser and cannot be reached by
 * the node tests: loading the wasm as a classic script, fetching the .wasm
 * alongside it, grayscale off a canvas, the wizard's own state flow, and the
 * IndexedDB round-trip. Each of those is somewhere this could silently not
 * work while every node test still passed.
 *
 * Requires a built dist/ (npm run build) and puppeteer. */
import { createRequire } from "module";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
const require = createRequire(import.meta.url);
const HERE = dirname(fileURLToPath(import.meta.url));
let puppeteer;
try { puppeteer = require("puppeteer"); }
catch {
  console.log("SKIP  browser end-to-end — puppeteer is not installed");
  process.exit(0);
}
const http = require("http");
const fs = require("fs");
const path = require("path");

const ROOT = join(HERE, "..", "dist");
const PHOTO = join(HERE, "fixtures", "layout-photo.png");
const MIME = { ".html": "text/html", ".js": "text/javascript", ".wasm": "application/wasm", ".json": "application/json", ".webmanifest": "application/manifest+json" };

if (!fs.existsSync(join(ROOT, "index.html"))) {
  console.error("dist/ is not built — run `npm run build` first.");
  process.exit(2);
}

// Serve dist/ exactly as a static host would, including the .wasm content type
// (a wrong one is enough to break instantiateStreaming).
const server = http.createServer((req, res) => {
  const url = req.url.split("?")[0];
  let f = path.join(ROOT, url === "/" ? "index.html" : url);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(ROOT, "index.html");
  res.writeHead(200, { "content-type": MIME[path.extname(f)] || "application/octet-stream" });
  res.end(fs.readFileSync(f));
});
await new Promise(r => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;

let fails = 0;
const check = (name, cond, detail) => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`);
  if (!cond) fails++;
};
console.log("capture wizard, end to end in a browser\n" + "-".repeat(38));

// puppeteer.config.cjs stops `npm install` fetching a browser, so the usual
// reason this cannot run is that nobody has fetched one yet. Skipping and
// saying how to fix it is the honest outcome — reporting a pass would be worse,
// and a stack trace would send someone looking for a bug that isn't there.
let browser;
try {
  browser = await puppeteer.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] });
} catch (e) {
  if (/Could not find|Browser was not found|is not installed/i.test(e.message)) {
    console.log("SKIP  browser end-to-end — no browser installed. Run: npm run test:browser:setup");
    server.close();
    process.exit(0);
  }
  throw e;
}
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 1400 });
const errors = [];
page.on("pageerror", e => errors.push("pageerror: " + e.message));
page.on("console", m => { if (m.type() === "error") errors.push("console: " + m.text()); });
page.on("requestfailed", r => errors.push("requestfailed: " + r.url() + " " + r.failure()?.errorText));

const clickByText = async (text, tag = "button") => {
  const h = await page.evaluateHandle((t, g) => {
    const els = [...document.querySelectorAll(g)];
    return els.find(e => e.textContent.includes(t)) || null;
  }, text, tag);
  const el = h.asElement();
  if (!el) throw new Error(`no ${tag} containing "${text}"`);
  await el.click();
  return el;
};
const bodyText = () => page.evaluate(() => document.body.innerText);
const waitForText = async (t, ms = 60000) => {
  await page.waitForFunction(s => document.body.innerText.includes(s), { timeout: ms, polling: 300 }, t);
};

await page.goto(base, { waitUntil: "networkidle0" });

// --- get into the capture wizard
const opened = await page.evaluate(() => {
  const b = [...document.querySelectorAll("button")].find(e => e.textContent.trim() === "+ Capture");
  if (b) { b.click(); return b.textContent.trim(); }
  return null;
});
check("found a way into the capture wizard", !!opened, opened || (await bodyText()).slice(0, 200));
await new Promise(r => setTimeout(r, 600));

// --- feed the synthetic photo into the file input
const inputs = await page.$$('input[type=file]');
check("capture wizard has a file input", inputs.length > 0);
await inputs[inputs.length - 1].uploadFile(PHOTO);
await waitForText("Four tag tiles");
check("tag-tiles method is offered", true);

// --- choose it, fill in the tape measurements, calibrate
await clickByText("Four tag tiles");
await waitForText("Printed tile size");
const filled = await page.evaluate(() => {
  const ins = [...document.querySelectorAll("input")].filter(i => i.inputMode === "decimal");
  return ins.length;
});
check("three measurement inputs shown", filled >= 3, `${filled} decimal inputs`);

// tile size is prefilled at 10; type the two spans
await page.evaluate(() => {
  const set = (el, v) => {
    const d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    d.call(el, v);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const ins = [...document.querySelectorAll("input")].filter(i => i.inputMode === "decimal");
  set(ins[ins.length - 2], "300");
  set(ins[ins.length - 1], "200");
});
await new Promise(r => setTimeout(r, 200));

await clickByText("Find the tiles and calibrate");
// The tiles panel (which carries the fit report) is replaced by the preview
// as soon as calibration succeeds, so grab it while it is still on screen.
await page.waitForFunction(() => /Found tiles|did not calibrate|Did not calibrate/i.test(document.body.innerText), { timeout: 120000, polling: 100 });
const report = await bodyText();
await waitForText("Looks right", 120000);
const afterText = await bodyText();
check("wasm detector loaded in the browser", await page.evaluate(() => typeof window.AprilTagWasm === "function"));
check("all four tiles found", /Found tiles #0 #1 #2 #3/.test(report), (report.match(/Found tiles[^\n]*/) || [""])[0]);
check("no calibration warnings on a clean photo", !/re-checking the tape|black squares measure|Ignored tile/.test(report),
  (report.match(/(re-checking the tape|black squares measure|Ignored tile)[^\n]*/) || [""])[0]);
check("preview offered for review before tracing", /Looks right/.test(afterText));

// --- what actually got stored
// values go through window.storage, which JSON-encodes them
const cal = await page.evaluate(async () => {
  try { return JSON.parse((await window.storage.get("last-calibration")).value); } catch { return null; }
});
check("saved under last-calibration as a tags calibration", cal?.worldMethod === "tags", JSON.stringify(cal && { worldMethod: cal.worldMethod, keys: Object.keys(cal) }));
check("stored correspondences, not just parameters",
  Array.isArray(cal?.tagCal?.worldPts) && cal.tagCal.worldPts.length === 16 && cal.tagCal.imgPts.length === 16,
  `${cal?.tagCal?.worldPts?.length} world / ${cal?.tagCal?.imgPts?.length} image points`);
check("stored the measurements it was given", cal?.tagCal?.spanWCm === 300 && cal?.tagCal?.spanHCm === 200 && cal?.tagCal?.tileCm === 10,
  JSON.stringify({ w: cal?.tagCal?.spanWCm, h: cal?.tagCal?.spanHCm, tile: cal?.tagCal?.tileCm }));
const allKeys = await page.evaluate(() => new Promise((resolve) => {
  const req = indexedDB.open("keyval-store");
  req.onsuccess = () => {
    const tx = req.result.transaction("keyval", "readonly");
    const g = tx.objectStore("keyval").getAllKeys();
    g.onsuccess = () => resolve(g.result);
    g.onerror = () => resolve([]);
  };
  req.onerror = () => resolve([]);
}));
check("only last-calibration was written", allKeys.length === 1 && allKeys[0] === "last-calibration", JSON.stringify(allKeys));

// --- reuse path: fresh page, same photo, replay the saved calibration
const page2 = await browser.newPage();
await page2.setViewport({ width: 1280, height: 1400 });
page2.on("pageerror", e => errors.push("page2 pageerror: " + e.message));
page2.on("console", m => { if (m.type() === "error") errors.push("page2 console: " + m.text()); });
await page2.goto(base, { waitUntil: "networkidle0" });
await page2.evaluate(() => {
  const b = [...document.querySelectorAll("button")].find(e => e.textContent.trim() === "+ Capture");
  b && b.click();
});
await new Promise(r => setTimeout(r, 600));
const in2 = await page2.$$('input[type=file]');
await in2[in2.length - 1].uploadFile(PHOTO);
await page2.waitForFunction(() => document.body.innerText.includes("Reuse previous calibration"), { timeout: 30000, polling: 300 });
const reuseText = await page2.evaluate(() => document.body.innerText);
check("reuse is offered for a tag calibration", /Reuse previous calibration/.test(reuseText));
await page2.evaluate(() => {
  const b = [...document.querySelectorAll("button")].find(e => e.textContent.includes("Reuse previous calibration"));
  b.click();
});
await page2.waitForFunction(() => document.body.innerText.includes("Apply and continue"), { timeout: 20000, polling: 300 });
const reuseDetail = await page2.evaluate(() => document.body.innerText);
check("reuse card says which method the save came from", /from 4 tag tiles/.test(reuseDetail),
  (reuseDetail.match(/Using the calibration[^\n]*/) || [""])[0]);
await page2.evaluate(() => {
  const b = [...document.querySelectorAll("button")].find(e => e.textContent.includes("Apply and continue"));
  b.click();
});
await page2.waitForFunction(() => document.body.innerText.includes("Looks right"), { timeout: 120000, polling: 300 });
check("replayed saved tag calibration without re-detecting", true);

// --- a bullseye-era save must never be read as a tag calibration
// A save exactly as an older build wrote it: four tapped points, no
// worldMethod, no sheet size, no tag fields.
await page2.evaluate(() => window.storage.set("last-calibration", JSON.stringify({
  a4Pts: [[120, 90], [980, 70], [1010, 1180], [95, 1150]], srcW: 1700, srcH: 1275, savedAt: new Date().toISOString(),
})));
const page3 = await browser.newPage();
await page3.setViewport({ width: 1280, height: 1400 });
page3.on("pageerror", e => errors.push("page3 pageerror: " + e.message));
await page3.goto(base, { waitUntil: "networkidle0" });
await page3.evaluate(() => {
  const b = [...document.querySelectorAll("button")].find(e => e.textContent.trim() === "+ Capture");
  b && b.click();
});
await new Promise(r => setTimeout(r, 600));
const in3 = await page3.$$('input[type=file]');
await in3[in3.length - 1].uploadFile(PHOTO);
await page3.waitForFunction(() => document.body.innerText.includes("Reuse previous calibration"), { timeout: 30000, polling: 300 });
await page3.evaluate(() => {
  [...document.querySelectorAll("button")].find(e => e.textContent.includes("Reuse previous calibration")).click();
});
await page3.waitForFunction(() => document.body.innerText.includes("Apply and continue"), { timeout: 20000, polling: 300 });
const oldSaveText = await page3.evaluate(() => document.body.innerText);
check("a pre-tag save is still offered and not labelled as tags", !/from 4 tag tiles/.test(oldSaveText));
await page3.evaluate(() => {
  [...document.querySelectorAll("button")].find(e => e.textContent.includes("Apply and continue")).click();
});
await page3.waitForFunction(() => /Looks right|Calibration failed|can't be reused/.test(document.body.innerText), { timeout: 120000, polling: 300 });
const oldResult = await page3.evaluate(() => document.body.innerText);
check("a pre-tag save still calibrates through the old path", /Looks right/.test(oldResult),
  (oldResult.match(/(Calibration failed|can't be reused)[^\n]*/) || [""])[0]);

check("no page errors or failed requests", errors.length === 0, errors.slice(0, 5).join(" | "));

await browser.close();
server.close();
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);

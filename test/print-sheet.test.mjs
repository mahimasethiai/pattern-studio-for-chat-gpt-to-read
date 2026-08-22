/* Does the printable sheet the app generates actually decode?
 *
 * A wrong bit in a tag36h11 pattern does not look wrong on paper — it decodes
 * as a different ID, or silently not at all, and the first sign of trouble is
 * a calibration that will not find its tiles. So the sheet is rasterised
 * straight from the <rect> geometry the generator emits — not from TAG_BITS,
 * which would only re-test the constant against itself — and pushed through
 * the real detector. */
import { makeDetector, reporter } from "./scene.mjs";
import { buildTagSheetHTML, TAG_ROLES, tagCmFromTileCm } from "../src/tagcal.js";

const { check, done } = reporter("printable tile sheet");
const detect = await makeDetector();

for (const tileCm of [8, 10, 12.5]) {
  const pages = buildTagSheetHTML(tileCm).split("<section>").slice(1);
  check(`${tileCm}cm sheet has one page per tile`, pages.length === TAG_ROLES.length, `${pages.length} pages`);

  for (let i = 0; i < pages.length; i++) {
    const { id, role } = TAG_ROLES[i];
    const rects = [...pages[i].matchAll(/<rect x="([-\d.]+)" y="([-\d.]+)" width="([\d.]+)" height="([\d.]+)" fill="#000"\/>/g)]
      .map(m => m.slice(1).map(Number));
    const PX = 30, pad = 2 * PX;                       // 30 px/cm, on a wide white surround
    const W = Math.round(tileCm * PX) + 2 * pad, H = W;
    const gray = new Uint8Array(W * H).fill(255);
    for (const [x, y, w, h] of rects) {
      const x0 = Math.round(x * PX) + pad, y0 = Math.round(y * PX) + pad;
      const x1 = Math.round((x + w) * PX) + pad, y1 = Math.round((y + h) * PX) + pad;
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) gray[yy * W + xx] = 0;
    }
    const dets = detect(gray, W, H);
    let span = 0;
    if (dets.length) {
      const xs = dets[0].corners.map(c => c.x), ys = dets[0].corners.map(c => c.y);
      span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / PX;
    }
    const want = tagCmFromTileCm(tileCm);
    check(`${tileCm}cm page ${i} (${role}) decodes as #${id} at the right size`,
      dets.length === 1 && dets[0].id === id && Math.abs(span - want) < 0.05,
      `decoded ${dets.length ? "#" + dets[0].id : "nothing"}, black square ${span.toFixed(3)}cm (want ${want.toFixed(3)})`);
  }
}

const fallback = buildTagSheetHTML(0);
check("a zero tile size falls back rather than printing a zero-size tile", fallback.includes("10.00 cm"));
check("the sheet warns against Fit to page", /PRINT AT 100%/.test(fallback));
check("each page names the position its tile goes in", TAG_ROLES.every(t => fallback.includes(t.role)));

done();

/* Old corner-card calibration vs tags-around-the-layout, on the SAME camera.
 *
 * The point is not that a homography is "more correct" one way than the other
 * — with perfect inputs both are exact. It is that real inputs carry a couple
 * of pixels of corner error, and that error extrapolates in proportion to how
 * far the content sits from the reference. */
import { SRC_W, SRC_H, makeCamera, renderScene, makeDetector, applyH, invert3 } from "../scene.mjs";
import { buildTagCalibration, tagCmFromTileCm } from "../../src/tagcal.js";
import { computeHomography } from "../../src/geometry.js";

const SPAN_W = 300, SPAN_H = 200, OFF = 20;
const LAYOUT_W = SPAN_W + 40, LAYOUT_H = SPAN_H + 40;
const Himg = makeCamera(LAYOUT_W, LAYOUT_H);

const PROBES = [];
for (let X = OFF; X <= OFF + SPAN_W; X += SPAN_W / 4)
  for (let Y = OFF; Y <= OFF + SPAN_H; Y += SPAN_H / 4) PROBES.push([X, Y]);

// worst/mean error of a calibration whose world origin is at (ox,oy) in scene coords
function errors(H, ox, oy) {
  const Hi = invert3(H);
  let worst = 0, sum = 0;
  for (const [X, Y] of PROBES) {
    const [px, py] = applyH(Himg, X, Y);
    const [Xe, Ye] = applyH(Hi, px, py);
    const e = Math.hypot(Xe - (X - ox), Ye - (Y - oy));
    sum += e; if (e > worst) worst = e;
  }
  return { worst, mean: sum / PROBES.length };
}

const extrapolationRatio = (worldPts) => {
  const xs = worldPts.map(p => p[0]), ys = worldPts.map(p => p[1]);
  const refDiag = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  // content bbox as rectifyWithA4Local computes it: photographed content, with
  // the reference's own footprint plus 2cm always included
  const cMinX = Math.min(0, Math.min(...xs) - 2), cMaxX = Math.max(SPAN_W + 2 * OFF, Math.max(...xs) + 2);
  const cMinY = Math.min(0, Math.min(...ys) - 2), cMaxY = Math.max(SPAN_H + 2 * OFF, Math.max(...ys) + 2);
  return Math.hypot(cMaxX - cMinX, cMaxY - cMinY) / refDiag;
};

// ---- OLD: printed bullseye card, A4_TARGET_PTS, sitting in the top-left corner
const A4_TARGET_PTS = [[3.2, 3.2], [17.8, 3.2], [17.8, 26.5], [3.2, 26.5]];
const CARD_AT = [5, 5]; // card's world origin in scene coords
// deterministic sub-pixel jitter, so the run is repeatable
const jitter = (i, k) => ((Math.sin(i * 12.9898 + k * 78.233) * 43758.5453) % 1) * 2 - 1;

console.log(`layout ${SPAN_W}x${SPAN_H}cm, photo ${SRC_W}x${SRC_H} (${(SRC_W / LAYOUT_W).toFixed(2)} px/cm)\n`);
console.log("corner error │ OLD bullseye card (14.6x23.3cm, in a corner)  │ NEW 4 tags around the layout");
console.log("  (pixels)   │  meanErr    worstErr                         │  meanErr    worstErr");

// ---- NEW: four 8cm tiles at the layout's corners, detected for real
const tileCm = 8, tagCm = tagCmFromTileCm(tileCm);
const centres = { 0: [OFF, OFF], 1: [OFF + SPAN_W, OFF], 2: [OFF + SPAN_W, OFF + SPAN_H], 3: [OFF, OFF + SPAN_H] };
const detect = await makeDetector();
const tiles = Object.entries(centres).map(([id, [cx, cy]]) => ({ id: Number(id), cx, cy, tileCm, rotDeg: 0 }));
const gray = renderScene(SRC_W, SRC_H, Himg, tiles, { SS: 2 });
const dets = detect(gray, SRC_W, SRC_H);
const tagRes = buildTagCalibration({ detections: dets, tagSizeCm: tagCm, spanWCm: SPAN_W, spanHCm: SPAN_H });
if (!tagRes.ok) throw new Error("tag calibration failed: " + tagRes.error);
const tagErr = errors(tagRes.H, OFF, OFF);

for (const px of [0, 1, 2, 3]) {
  const imgPts = A4_TARGET_PTS.map(([X, Y], i) => {
    const [x, y] = applyH(Himg, CARD_AT[0] + X, CARD_AT[1] + Y);
    return [x + jitter(i, px) * px, y + jitter(i + 4, px) * px];
  });
  const Hcard = computeHomography(A4_TARGET_PTS, imgPts);
  // world origin for the card path is the card's own sheet origin
  const eCard = errors(Hcard, CARD_AT[0], CARD_AT[1]);
  console.log(`     ±${px}      │  ${eCard.mean.toFixed(2).padStart(7)}cm  ${eCard.worst.toFixed(2).padStart(7)}cm ` +
    `                        │  ${tagErr.mean.toFixed(3).padStart(6)}cm  ${tagErr.worst.toFixed(3).padStart(7)}cm` +
    (px ? "   (detected, no synthetic jitter)" : ""));
}

console.log(`\nextrapolationRatio  old card : ${extrapolationRatio(A4_TARGET_PTS.map(([x, y]) => [x + CARD_AT[0], y + CARD_AT[1]])).toFixed(1)}x`);
console.log(`extrapolationRatio  4 tags   : ${extrapolationRatio(tagRes.worldPts).toFixed(1)}x`);
console.log(`tag fit: used ${tagRes.usedIds.join(",")}  rms ${tagRes.rmsCm.toFixed(3)}cm  max ${tagRes.maxCm.toFixed(3)}cm`);

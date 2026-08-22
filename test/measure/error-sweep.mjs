/* WHERE the thresholds in buildTagCalibration come from.
 *
 * How big does the residual actually get for a given amount of real-world
 * wrongness, and how big is the error that wrongness causes? The first version
 * of these thresholds was guessed, and let an 8cm-misplaced tile through at a
 * cost of 7.8cm of silent error. These are the numbers they are set from.
 *
 * Section C is the interesting one: a mis-entered TAG size leaves the recovered
 * distance exactly right (300.0cm every row) because the measured spacings
 * dominate the scale — which is why it warns rather than refuses. */
import { SRC_W, SRC_H, makeCamera, renderScene, makeDetector, applyH, invert3 } from "../scene.mjs";
import { buildTagCalibration, tagCmFromTileCm } from "../../src/tagcal.js";
import { computeHomographyLS } from "../../src/geometry.js";

const SPAN_W = 300, SPAN_H = 200, OFF = 20, tileCm = 8;
const tagCm = tagCmFromTileCm(tileCm);
const Himg = makeCamera(SPAN_W + 40, SPAN_H + 40);
const detect = await makeDetector();

const PROBES = [];
for (let X = OFF; X <= OFF + SPAN_W; X += SPAN_W / 4)
  for (let Y = OFF; Y <= OFF + SPAN_H; Y += SPAN_H / 4) PROBES.push([X, Y]);
function worstErr(H) {
  const Hi = invert3(H);
  let worst = 0;
  for (const [X, Y] of PROBES) {
    const [px, py] = applyH(Himg, X, Y);
    const [Xe, Ye] = applyH(Hi, px, py);
    worst = Math.max(worst, Math.hypot(Xe - (X - OFF), Ye - (Y - OFF)));
  }
  return worst;
}

const base = { 0: [OFF, OFF], 1: [OFF + SPAN_W, OFF], 2: [OFF + SPAN_W, OFF + SPAN_H], 3: [OFF, OFF + SPAN_H] };
const sceneWith = (shift = {}) => renderScene(SRC_W, SRC_H, Himg,
  Object.entries(base).map(([id, [cx, cy]]) => ({
    id: Number(id), cx: cx + ((shift[id] || [0, 0])[0]), cy: cy + ((shift[id] || [0, 0])[1]), tileCm, rotDeg: 0,
  })), { SS: 2 });

// leave-one-out: fit on the other tiles, see where the held-out tile lands
function looCm(res, dets) {
  const byTag = new Map();
  for (let i = 0; i < res.worldPts.length; i++) {
    const id = res.usedIds[Math.floor(i / 4)];
    if (!byTag.has(id)) byTag.set(id, []);
    byTag.get(id).push(i);
  }
  const out = new Map();
  for (const id of res.usedIds) {
    const keep = [...byTag.entries()].filter(([k]) => k !== id).flatMap(([, ix]) => ix);
    const H = computeHomographyLS(keep.map(i => res.worldPts[i]), keep.map(i => res.imgPts[i]));
    if (!H) { out.set(id, Infinity); continue; }
    const Hi = invert3(H);
    let m = 0;
    for (const i of byTag.get(id)) {
      const [X, Y] = applyH(Hi, res.imgPts[i][0], res.imgPts[i][1]);
      m = Math.max(m, Math.hypot(X - res.worldPts[i][0], Y - res.worldPts[i][1]));
    }
    out.set(id, m);
  }
  return out;
}

console.log("A) one tile physically shifted from where the measured layout says\n");
console.log("shift(cm)  shapeRms  tagScale   impliedErr   dropped   resulting worst probe err");
for (const s of [0, 0.5, 1, 2, 4, 8, 16]) {
  const gray = sceneWith({ 1: [s, 0] });
  const dets = detect(gray, SRC_W, SRC_H);
  const r = buildTagCalibration({ detections: dets, tagSizeCm: tagCm, spanWCm: SPAN_W, spanHCm: SPAN_H });
  if (!r.ok) { console.log(`${String(s).padStart(6)}     REFUSED: ${r.error.slice(0, 60)}`); continue; }
  const per = new Map();
  for (let i = 0; i < r.worldPts.length; i++) {
    const id = r.usedIds[Math.floor(i / 4)];
    const Hi = invert3(r.H);
    const [X, Y] = applyH(Hi, r.imgPts[i][0], r.imgPts[i][1]);
    const e = Math.hypot(X - r.worldPts[i][0], Y - r.worldPts[i][1]);
    per.set(id, Math.max(per.get(id) || 0, e));
  }
  console.log(`${String(s).padStart(6)}   ${r.rmsCm.toFixed(3).padStart(6)}   ${r.tagScale.toFixed(4).padStart(8)}   ${r.impliedErrCm.toFixed(2).padStart(8)}   ${(r.droppedIds.join(",")||"-").padStart(7)}   ${worstErr(r.H).toFixed(3).padStart(8)}`);
}

console.log("\nB) the entered tape measurement is wrong (true span 300cm)\n");
console.log("entered  rel err   shapeRms  tagScale   impliedErr    resulting scale error over 300cm");
const grayOK = sceneWith();
const detsOK = detect(grayOK, SRC_W, SRC_H);
for (const w of [300, 301, 302, 305, 310, 320, 340]) {
  const r = buildTagCalibration({ detections: detsOK, tagSizeCm: tagCm, spanWCm: w, spanHCm: SPAN_H });
  if (!r.ok) { console.log(`${String(w).padStart(6)}     REFUSED: ${r.error.slice(0, 60)}`); continue; }
  // a piece really 300cm wide would be reported as this many cm
  const Hi = invert3(r.H);
  const a = applyH(Himg, OFF, OFF), b = applyH(Himg, OFF + SPAN_W, OFF);
  const A = applyH(Hi, a[0], a[1]), B = applyH(Hi, b[0], b[1]);
  const got = Math.hypot(B[0] - A[0], B[1] - A[1]);
  console.log(`${String(w).padStart(6)}  ${(100 * (w - 300) / 300).toFixed(1).padStart(6)}%   ${r.rmsCm.toFixed(3).padStart(6)}   ${r.tagScale.toFixed(4).padStart(8)}   ${r.impliedErrCm.toFixed(2).padStart(8)}    ${got.toFixed(1)}cm reported (${(got - 300).toFixed(1)}cm off)   warn:${r.warnings.length}`);
}

console.log("\nC) the entered TAG SIZE is wrong (true black square 6.4cm)\n");
console.log("entered  shapeRms  tagScale   impliedErr    reported width of a true 300cm span");
for (const t of [6.4, 6.6, 7.0, 8.0]) {
  const r = buildTagCalibration({ detections: detsOK, tagSizeCm: t, spanWCm: SPAN_W, spanHCm: SPAN_H });
  if (!r.ok) { console.log(`${String(t).padStart(6)}     REFUSED: ${r.error.slice(0, 70)}`); continue; }
  const Hi = invert3(r.H);
  const a = applyH(Himg, OFF, OFF), b = applyH(Himg, OFF + SPAN_W, OFF);
  const A = applyH(Hi, a[0], a[1]), B = applyH(Hi, b[0], b[1]);
  console.log(`${String(t).padStart(6)}  ${r.rmsCm.toFixed(3).padStart(6)}   ${r.tagScale.toFixed(4).padStart(8)}   ${r.impliedErrCm.toFixed(2).padStart(8)}    ${Math.hypot(B[0] - A[0], B[1] - A[1]).toFixed(1)}cm    warn:${r.warnings.length}`);
}

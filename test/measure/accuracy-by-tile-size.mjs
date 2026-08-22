/* Accuracy against ground truth, across printed tile sizes.
 *
 * The layout's true diagonal is 360.56cm; the last column is what the
 * calibration says it is. This is the tape-measure check, with the tape
 * replaced by exact arithmetic. */
import { SRC_W, SRC_H, makeCamera, renderScene, makeDetector, applyH, invert3 } from "../scene.mjs";
import { buildTagCalibration, tagCmFromTileCm } from "../../src/tagcal.js";

const SPAN_W = 300, SPAN_H = 200;            // tile centre-to-centre, cm (the tape-measured numbers)
const LAYOUT_W = SPAN_W + 40, LAYOUT_H = SPAN_H + 40;
const OFF = 20;                              // layout margin so tiles sit inside the frame
const Himg = makeCamera(LAYOUT_W, LAYOUT_H); // world(cm) -> image(px), ground truth

const centres = { 0: [OFF, OFF], 1: [OFF + SPAN_W, OFF], 2: [OFF + SPAN_W, OFF + SPAN_H], 3: [OFF, OFF + SPAN_H] };

const detect = await makeDetector();

// Probe points spread across the whole layout — these stand in for pattern
// pieces. Ground truth world position is known exactly, so "measure a known
// distance and compare" becomes an exact numeric check.
const PROBES = [];
for (let X = OFF; X <= OFF + SPAN_W; X += SPAN_W / 4)
  for (let Y = OFF; Y <= OFF + SPAN_H; Y += SPAN_H / 4) PROBES.push([X, Y]);

function measureError(H) {
  const Hi = invert3(H);
  let worst = 0, sum = 0;
  for (const [X, Y] of PROBES) {
    const [px, py] = applyH(Himg, X, Y);      // where the camera really sees it
    const [Xe, Ye] = applyH(Hi, px, py);      // where the calibration says it is
    const e = Math.hypot(Xe - (X - OFF), Ye - (Y - OFF)); // calibration origin is tile 0
    sum += e; if (e > worst) worst = e;
  }
  return { worst, mean: sum / PROBES.length };
}

// Longest distance error: the number a tape measure would actually catch.
function diagonalError(H) {
  const Hi = invert3(H);
  const a = applyH(Himg, OFF, OFF), b = applyH(Himg, OFF + SPAN_W, OFF + SPAN_H);
  const A = applyH(Hi, a[0], a[1]), B = applyH(Hi, b[0], b[1]);
  const got = Math.hypot(B[0] - A[0], B[1] - A[1]);
  const truth = Math.hypot(SPAN_W, SPAN_H);
  return { got, truth, errCm: got - truth };
}

console.log(`layout ${SPAN_W}x${SPAN_H}cm  photo ${SRC_W}x${SRC_H}px  (${(SRC_W / LAYOUT_W).toFixed(2)} px/cm)\n`);
console.log("tile  black  px/tag  found  rmsCm   maxCm   meanErr  worstErr  diagonal(300x200 -> 360.56cm)");

for (const tileCm of [8, 10, 12, 15, 20, 25]) {
  const tagCm = tagCmFromTileCm(tileCm);
  const tiles = Object.entries(centres).map(([id, [cx, cy]]) => ({ id: Number(id), cx, cy, tileCm, rotDeg: 0 }));
  const gray = renderScene(SRC_W, SRC_H, Himg, tiles, { SS: 2 });
  const dets = detect(gray, SRC_W, SRC_H);
  const pxPerTag = (tagCm * SRC_W) / LAYOUT_W;
  const res = buildTagCalibration({ detections: dets, tagSizeCm: tagCm, spanWCm: SPAN_W, spanHCm: SPAN_H });
  if (!res.ok) {
    console.log(`${String(tileCm).padStart(4)}  ${tagCm.toFixed(1).padStart(5)}  ${pxPerTag.toFixed(0).padStart(6)}  ${String(dets.length).padStart(5)}  FAILED: ${res.error}`);
    continue;
  }
  const m = measureError(res.H), d = diagonalError(res.H);
  console.log(`${String(tileCm).padStart(4)}  ${tagCm.toFixed(1).padStart(5)}  ${pxPerTag.toFixed(0).padStart(6)}  ${String(dets.length).padStart(5)}  ${res.rmsCm.toFixed(3).padStart(6)}  ${res.maxCm.toFixed(3).padStart(6)}  ${m.mean.toFixed(3).padStart(7)}  ${m.worst.toFixed(3).padStart(8)}  ${d.got.toFixed(2)} (${d.errCm >= 0 ? "+" : ""}${d.errCm.toFixed(2)}cm)`);
}

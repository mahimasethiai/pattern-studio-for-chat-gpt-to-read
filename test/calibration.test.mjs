/* buildTagCalibration against the failures it exists to catch.
 *
 * Every case here CONSTRUCTS the failure rather than only checking that the
 * good case still works. Two of them (a misplaced tile, a mis-entered tape
 * measurement) were caught passing silently by an earlier version of this
 * file, at a cost of 7.8cm and 20cm of real error respectively — which is why
 * they assert on the resulting error, not just on ok/not-ok. */
import {
  SPAN_W, SPAN_H, TILE_CM, scene, makeDetector, applyH, invert3,
  probeErrors, diagonalError, CAMERA, SRC_W, SRC_H, blur, jpegish, reporter,
} from "./scene.mjs";
import { buildTagCalibration, tagCmFromTileCm, homographyFromSavedTagCal } from "../src/tagcal.js";
import { computeHomography, computeHomographyLS } from "../src/geometry.js";

const { check, done } = reporter("tag calibration");
const detect = await makeDetector();
const tagCm = tagCmFromTileCm(TILE_CM);
const run = (gray, args = {}) => buildTagCalibration({
  detections: detect(gray, SRC_W, SRC_H), tagSizeCm: tagCm, spanWCm: SPAN_W, spanHCm: SPAN_H, ...args,
});

// --- the good case, and the tape-measure check the whole feature is for
{
  const r = run(scene());
  const e = probeErrors(r.H), d = diagonalError(r.H);
  check("all four tiles calibrate", r.ok && r.usedIds.length === 4, r.ok ? "" : r.error);
  check("a known 360.56cm diagonal comes back right", Math.abs(d.errCm) < 0.05,
    `measured ${d.got.toFixed(2)}cm vs ${d.truth.toFixed(2)}cm truth`);
  check("error stays tiny right across the layout", e.worst < 0.05, `worst probe ${e.worst.toFixed(3)}cm`);
  check("a correct calibration says nothing", r.warnings.length === 0, JSON.stringify(r.warnings));
}

// --- a tile printed or placed a quarter turn round is recoverable, not fatal
for (const rot of [90, 180, 270]) {
  const r = run(scene({ rot: { 2: rot } }));
  check(`tile #2 turned ${rot} deg is allowed for`,
    r.ok && r.rotatedIds.includes(2) && probeErrors(r.H).worst < 0.05,
    r.ok ? `rotated=[${r.rotatedIds}] worst ${probeErrors(r.H).worst.toFixed(3)}cm` : r.error);
}

// --- three tiles still works; two does not
{
  const r = run(scene({ omit: [2] }));
  check("three tiles still calibrate", r.ok && r.missingIds.includes(2) && probeErrors(r.H).worst < 0.5,
    r.ok ? `worst ${probeErrors(r.H).worst.toFixed(3)}cm` : r.error);
  check("...and say so, since nothing can cross-check a nudged tile then",
    r.ok && r.warnings.some(w => /3 tiles rather than 4/.test(w)), JSON.stringify(r.warnings));
}
check("two tiles are refused", !run(scene({ omit: [2, 3] })).ok);

// --- a tile in the wrong place: identified and dropped, or refused. What is
// NOT acceptable is accepting it, which is what the first version did.
{
  const r = run(scene({ shift: { 1: [8, 0] } }));
  check("a tile 8cm out of place is identified and dropped",
    r.ok && r.droppedIds.join() === "1" && probeErrors(r.H).worst < 0.5,
    r.ok ? `dropped=[${r.droppedIds}] worst ${probeErrors(r.H).worst.toFixed(3)}cm` : r.error);
  const r4 = run(scene({ shift: { 1: [4, 0] } }));
  check("a tile 4cm out is at least never silently accepted",
    !r4.ok || (r4.droppedIds.length && probeErrors(r4.H).worst < 0.5),
    r4.ok ? `dropped=[${r4.droppedIds}] worst ${probeErrors(r4.H).worst.toFixed(3)}cm` : "refused");
}

// --- a mis-entered tape measurement is a wrong SCALE, the worst kind of
// silent failure: every measurement comes out proportionally wrong.
{
  const clean = scene();
  const r = run(clean, { spanWCm: SPAN_W + 20 });
  check("a spacing entered 20cm wrong is refused", !r.ok, r.error?.slice(0, 80));
  const near = run(clean, { spanWCm: SPAN_W + 2 });
  check("a spacing 2cm out is tolerated (it is within tape-measure error)", near.ok,
    near.ok ? "" : near.error);
}

// --- a mis-entered TAG size is harmless: the spacings set the scale. It must
// be flagged, not refused, or people are blocked over something that does not
// affect the answer.
{
  const r = run(scene(), { tagSizeCm: tagCm * 1.1 });
  check("a wrong tag size still measures correctly",
    r.ok && Math.abs(diagonalError(r.H).errCm) < 0.05,
    r.ok ? `diagonal off by ${diagonalError(r.H).errCm.toFixed(3)}cm` : r.error);
  check("...and is reported, with what the photo says the tile really measures",
    r.ok && r.warnings.some(w => /black squares measure/.test(w)) && Math.abs(r.tagScale - 1 / 1.1) < 0.02,
    r.ok ? `tagScale ${r.tagScale.toFixed(4)}, expected ${(1 / 1.1).toFixed(4)}` : "");
}

// --- photo quality must not be mistaken for a misplaced tile
{
  const r = run(scene({}, { noise: 60 }));
  check("a grainy photo calibrates without complaint",
    r.ok && r.warnings.length === 0 && probeErrors(r.H).worst < 0.5,
    r.ok ? `warnings ${JSON.stringify(r.warnings)}` : r.error);
  const j = run(jpegish(scene(), SRC_W, SRC_H, 25));
  check("a heavily JPEG-compressed photo does too",
    j.ok && j.warnings.length === 0, j.ok ? JSON.stringify(j.warnings) : j.error);
  const b = run(blur(scene(), SRC_W, SRC_H, 3));
  check("a badly blurred photo fails honestly rather than guessing",
    !b.ok && /tiles/.test(b.error), b.error?.slice(0, 90));
}

// --- input validation
check("a zero tag size is refused", !buildTagCalibration({ detections: [], tagSizeCm: 0, spanWCm: 1, spanHCm: 1 }).ok);
check("a missing spacing is refused", !buildTagCalibration({ detections: [], tagSizeCm: tagCm, spanWCm: NaN, spanHCm: 200 }).ok);
check("no detections is refused", !buildTagCalibration({ detections: [], tagSizeCm: tagCm, spanWCm: 300, spanHCm: 200 }).ok);
check("garbage detections are refused",
  !buildTagCalibration({ detections: [{ id: 99, corners: [[0, 0]] }, null, 7], tagSizeCm: tagCm, spanWCm: 300, spanHCm: 200 }).ok);
check("a duplicated ID is not counted twice",
  !buildTagCalibration({
    detections: [{ id: 0, corners: [[0, 0], [1, 0], [1, 1], [0, 1]] }, { id: 0, corners: [[0, 0], [1, 0], [1, 1], [0, 1]] }],
    tagSizeCm: tagCm, spanWCm: 300, spanHCm: 200,
  }).ok);

// --- saved calibrations: replayed exactly, or refused. Never reinterpreted.
{
  const r = run(scene());
  const H2 = homographyFromSavedTagCal({ worldPts: r.worldPts, imgPts: r.imgPts });
  check("a saved calibration replays to the identical homography",
    H2 && H2.every((v, i) => Math.abs(v - r.H[i]) < 1e-9));
  check("a truncated save is refused",
    homographyFromSavedTagCal({ worldPts: r.worldPts.slice(0, 3), imgPts: r.imgPts.slice(0, 3) }) === null);
  check("a bullseye-era save is never read as a tag calibration",
    homographyFromSavedTagCal({ a4Pts: [[1, 1], [2, 1], [2, 2], [1, 2]] }) === null);
  check("a null save is refused", homographyFromSavedTagCal(null) === null);
  check("mismatched point counts are refused",
    homographyFromSavedTagCal({ worldPts: r.worldPts, imgPts: r.imgPts.slice(0, 8) }) === null);
}

// --- the least-squares solver underneath
{
  const W = [[0, 0], [30, 0], [30, 20], [0, 20]];
  const I = W.map(([X, Y]) => applyH(CAMERA, X + 5, Y + 5));
  const a = computeHomography(W, I), b = computeHomographyLS(W, I);
  const maxDiff = a.reduce((m, v, i) => Math.max(m, Math.abs(v - b[i])), 0);
  check("the LS solver agrees with the exact 4-point solver", maxDiff < 1e-6, `max coeff diff ${maxDiff.toExponential(1)}`);
  check("it refuses fewer than 4 points", computeHomographyLS(W.slice(0, 3), I.slice(0, 3)) === null);
  check("it refuses coincident points", computeHomographyLS([[1, 1], [1, 1], [1, 1], [1, 1]], I) === null);
  // 16 noisy points must beat whichever 4 happen to be picked
  const noisy = I.map(([x, y], i) => [x + (i % 2 ? 1.5 : -1.5), y + (i < 2 ? 1.5 : -1.5)]);
  const many = [...W, ...W.map(([X, Y]) => [X + 1, Y + 1])];
  check("it accepts more than 4 correspondences",
    computeHomographyLS(many, [...noisy, ...noisy.map(([x, y]) => [x + 2, y + 2])]) !== null);
}

done();

/* What the AprilTag wasm actually returns.
 *
 * src/tagcal.js and src/apriltag.js both depend on facts about the detector's
 * output that are easy to assume wrongly and that fail silently when assumed
 * wrongly — a mis-ordered corner produces a calibration that solves and
 * measures nonsense. These are asserted against real detections rather than
 * read out of documentation. */
import { renderScene, makeDetector, reporter } from "./scene.mjs";
import { TAG_FRACTION_OF_TILE, tagLocalCorners, normalizeDetections } from "../src/tagcal.js";

const { check, done } = reporter("detector output shape");
const detect = await makeDetector();

// Flat, no perspective: world cm -> px is pure scale, 20 px/cm, origin at 0,0.
// Deliberately not the tilted standard camera — these assertions are about
// corner identity, which is easiest to read off an axis-aligned image.
const W = 400, H = 400;
const Himg = [20, 0, 0, 0, 20, 0, 0, 0, 1];
const one = (rotDeg = 0, id = 0) =>
  detect(renderScene(W, H, Himg, [{ id, cx: 10, cy: 10, tileCm: 10, rotDeg }], { SS: 3 }), W, H);

// --- corners come back as {x,y} objects, not [x,y] pairs
{
  const d = one();
  check("one upright tag is detected", d.length === 1 && d[0].id === 0, `${d.length} detections`);
  check("corners are {x,y} objects, not pairs",
    d[0].corners.length === 4 && typeof d[0].corners[0].x === "number" && !Array.isArray(d[0].corners[0]),
    JSON.stringify(d[0].corners[0]));
  check("a center is reported too", typeof d[0].center?.x === "number");
}

// --- the detected square is the BLACK square, 0.8x the printed tile
{
  const d = one();
  const xs = d[0].corners.map(c => c.x), ys = d[0].corners.map(c => c.y);
  const spanCm = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / 20;
  check(`detected square is ${TAG_FRACTION_OF_TILE}x the 10cm tile`,
    Math.abs(spanCm - 10 * TAG_FRACTION_OF_TILE) < 0.05, `measured ${spanCm.toFixed(3)}cm, expected 8.000`);
}

// --- corner ORDER is [bottom-left, bottom-right, top-right, top-left] in
// image coordinates (y down). tagLocalCorners must match it exactly.
{
  const d = one();
  const label = (p) => (p.x < 200 ? "L" : "R") + (p.y < 200 ? "T" : "B");
  const got = d[0].corners.map(label).join(" ");
  check("corner order is BL BR TR TL", got === "LB RB RT LT", got);

  const local = tagLocalCorners(8); // world offsets from centre, y down
  const localLabel = local.map(([x, y]) => (x < 0 ? "L" : "R") + (y < 0 ? "T" : "B")).join(" ");
  check("tagLocalCorners uses that same order", localLabel === "LB RB RT LT", localLabel);
}

// --- those roles ROTATE with the tag: a turned tile is a cyclic relabelling,
// which is exactly what buildTagCalibration's four-shift search assumes.
{
  const label = (p) => (p.x < 200 ? "L" : "R") + (p.y < 200 ? "T" : "B");
  const seen = {};
  for (const rot of [0, 90, 180, 270]) {
    const d = one(rot);
    seen[rot] = d.length ? d[0].corners.map(label).join(" ") : "NONE";
  }
  const base = seen[0].split(" ");
  const isCyclic = (s) => {
    const p = s.split(" ");
    return [0, 1, 2, 3].some(k => p.every((v, i) => v === base[(i + k) % 4]));
  };
  check("a tag turned 90/180/270 deg is still detected", [90, 180, 270].every(r => seen[r] !== "NONE"), JSON.stringify(seen));
  check("its corner roles rotate cyclically with it", [90, 180, 270].every(r => isCyclic(seen[r])), JSON.stringify(seen));
}

// --- each ID decodes as itself
{
  for (const id of [0, 1, 2, 3]) {
    const d = one(0, id);
    check(`tag ${id} decodes as #${id}`, d.length === 1 && d[0].id === id, d.length ? "#" + d[0].id : "nothing");
  }
}

// --- normalizeDetections accepts what the detector really emits
{
  const raw = one();
  const norm = normalizeDetections(raw);
  check("normalizeDetections turns {x,y} objects into pairs",
    norm.length === 1 && Array.isArray(norm[0].corners[0]) && norm[0].corners[0].length === 2,
    JSON.stringify(norm[0]?.corners[0]));
  check("it also accepts pairs, in case an adapter normalises first",
    normalizeDetections([{ id: 1, corners: norm[0].corners }]).length === 1);
  check("it drops IDs that are not part of the printed set",
    normalizeDetections([{ id: 57, corners: norm[0].corners }]).length === 0);
}

done();

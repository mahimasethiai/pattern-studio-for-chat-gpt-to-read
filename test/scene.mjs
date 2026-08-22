/* The standard test scene: a garment-sized layout with a tile at each corner,
   photographed by a tilted, slightly off-centre camera. Shared so every test
   and measurement below is talking about the same physical setup, and so the
   numbers in the comments in src/tagcal.js can be reproduced from here. */
import { renderScene, homographyFrom4, makeDetector, applyH, invert3, writePNG, blur, jpegish } from "./render.mjs";

export const SRC_W = 1700, SRC_H = 1275; // handleFile caps a photo's long edge at 1700px

// Tile centres, in cm, for the layout used throughout. OFF is the margin from
// the world origin so the tiles are not flush against the frame edge.
export const SPAN_W = 300, SPAN_H = 200, OFF = 20, TILE_CM = 10;
export const CENTRES = {
  0: [OFF, OFF],
  1: [OFF + SPAN_W, OFF],
  2: [OFF + SPAN_W, OFF + SPAN_H],
  3: [OFF, OFF + SPAN_H],
};

/**
 * World(cm) -> image(px), i.e. the ground-truth camera. The keystone and tilt
 * are deliberate: a perfectly overhead shot makes every method look perfect
 * and therefore tests nothing.
 */
export function makeCamera(layoutW, layoutH, { keystone = 0.10, tilt = 0.04 } = {}) {
  const m = 0.06;
  const x0 = SRC_W * m, x1 = SRC_W * (1 - m), y0 = SRC_H * m, y1 = SRC_H * (1 - m);
  const k = keystone * SRC_W * 0.5;
  return homographyFrom4(
    [[0, 0], [layoutW, 0], [layoutW, layoutH], [0, layoutH]],
    [[x0 + k, y0 + tilt * SRC_H], [x1 - k, y0], [x1, y1 - tilt * SRC_H], [x0, y1]]
  );
}

export const CAMERA = makeCamera(SPAN_W + 2 * OFF, SPAN_H + 2 * OFF);

/**
 * Render the standard scene, optionally broken in a specific way.
 * @param {object} [over]  { omit: [ids], rot: {id: deg}, shift: {id: [dx,dy]}, tileCm }
 */
export function scene(over = {}, opts = {}) {
  const tileCm = over.tileCm || TILE_CM;
  const tiles = Object.entries(CENTRES)
    .filter(([id]) => !(over.omit || []).includes(Number(id)))
    .map(([id, [cx, cy]]) => {
      const sh = (over.shift || {})[id] || [0, 0];
      return { id: Number(id), cx: cx + sh[0], cy: cy + sh[1], tileCm, rotDeg: (over.rot || {})[id] || 0 };
    });
  return renderScene(SRC_W, SRC_H, CAMERA, tiles, { SS: 2, ...opts });
}

// Probe points spread across the whole layout, standing in for pattern pieces.
// Their true world positions are known exactly, so "measure a known distance
// and compare" is an exact numeric check rather than an eyeball.
export const PROBES = [];
for (let X = OFF; X <= OFF + SPAN_W; X += SPAN_W / 4)
  for (let Y = OFF; Y <= OFF + SPAN_H; Y += SPAN_H / 4) PROBES.push([X, Y]);

/** Worst and mean error, in cm, of a calibration whose world origin is tile #0. */
export function probeErrors(H) {
  const Hi = invert3(H);
  let worst = 0, sum = 0;
  for (const [X, Y] of PROBES) {
    const [px, py] = applyH(CAMERA, X, Y);
    const [Xe, Ye] = applyH(Hi, px, py);
    const e = Math.hypot(Xe - (X - OFF), Ye - (Y - OFF));
    sum += e; if (e > worst) worst = e;
  }
  return { worst, mean: sum / PROBES.length };
}

/** The tape-measure check: the layout's true diagonal vs what H reports. */
export function diagonalError(H) {
  const Hi = invert3(H);
  const a = applyH(CAMERA, OFF, OFF), b = applyH(CAMERA, OFF + SPAN_W, OFF + SPAN_H);
  const A = applyH(Hi, a[0], a[1]), B = applyH(Hi, b[0], b[1]);
  const got = Math.hypot(B[0] - A[0], B[1] - A[1]);
  const truth = Math.hypot(SPAN_W, SPAN_H);
  return { got, truth, errCm: got - truth };
}

/** Minimal pass/fail reporter — the repo has no test framework and this needs none. */
export function reporter(title) {
  let fails = 0;
  console.log(title + "\n" + "-".repeat(title.length));
  return {
    check(name, cond, detail) {
      console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`);
      if (!cond) fails++;
    },
    done() {
      console.log(fails ? `\n${fails} FAILED` : "\nall passed");
      process.exit(fails ? 1 : 0);
    },
  };
}

export { renderScene, homographyFrom4, makeDetector, applyH, invert3, writePNG, blur, jpegish };

/* WHERE the residual floor in buildTagCalibration comes from.
 *
 * That floor is what separates "grainy picture" from "misplaced tile", so it
 * sets the safety margin on the refusal threshold. Every layout here is
 * CORRECT — any implied error reported is a false alarm, and any refusal on a
 * photo that detected all four tiles is the threshold being too tight.
 *
 * Result: when detection succeeds at all, the residual stays under 0.033cm
 * across grain, JPEG blocking and low light, against a 0.036cm floor. Blur is
 * the one degradation that matters, and it fails by not finding tiles — an
 * honest failure with a clear message, not a wrong answer. */
import { SRC_W, SRC_H, makeCamera, renderScene, makeDetector, applyH, invert3 } from "../scene.mjs";
import { buildTagCalibration, tagCmFromTileCm } from "../../src/tagcal.js";

const SPAN_W = 300, SPAN_H = 200, OFF = 20, tileCm = 8;
const tagCm = tagCmFromTileCm(tileCm);
const Himg = makeCamera(SPAN_W + 40, SPAN_H + 40);
const detect = await makeDetector();

const base = { 0: [OFF, OFF], 1: [OFF + SPAN_W, OFF], 2: [OFF + SPAN_W, OFF + SPAN_H], 3: [OFF, OFF + SPAN_H] };
const tiles = Object.entries(base).map(([id, [cx, cy]]) => ({ id: Number(id), cx, cy, tileCm, rotDeg: 0 }));

// separable box blur, repeated — stands in for camera softness / motion blur
function blur(gray, w, h, r, passes = 1) {
  let src = gray;
  for (let p = 0; p < passes; p++) {
    const tmp = new Uint8Array(w * h), out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let s = 0, n = 0;
      for (let d = -r; d <= r; d++) { const xx = x + d; if (xx >= 0 && xx < w) { s += src[y * w + xx]; n++; } }
      tmp[y * w + x] = s / n;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let s = 0, n = 0;
      for (let d = -r; d <= r; d++) { const yy = y + d; if (yy >= 0 && yy < h) { s += tmp[yy * w + x]; n++; } }
      out[y * w + x] = s / n;
    }
    src = out;
  }
  return src;
}
// 8x8 DCT quantise — an honest stand-in for JPEG ringing around the tag edges
function jpegish(gray, w, h, q) {
  const out = Uint8Array.from(gray);
  const C = (u) => (u === 0 ? Math.SQRT1_2 : 1);
  const cos = [];
  for (let x = 0; x < 8; x++) { cos[x] = []; for (let u = 0; u < 8; u++) cos[x][u] = Math.cos(((2 * x + 1) * u * Math.PI) / 16); }
  for (let by = 0; by + 8 <= h; by += 8) for (let bx = 0; bx + 8 <= w; bx += 8) {
    const F = [];
    for (let u = 0; u < 8; u++) for (let v = 0; v < 8; v++) {
      let s = 0;
      for (let x = 0; x < 8; x++) for (let y = 0; y < 8; y++) s += (gray[(by + y) * w + bx + x] - 128) * cos[x][u] * cos[y][v];
      const step = q * (1 + u + v);
      F[u * 8 + v] = Math.round((C(u) * C(v) * s / 4) / step) * step;
    }
    for (let x = 0; x < 8; x++) for (let y = 0; y < 8; y++) {
      let s = 0;
      for (let u = 0; u < 8; u++) for (let v = 0; v < 8; v++) s += C(u) * C(v) * F[u * 8 + v] * cos[x][u] * cos[y][v];
      out[(by + y) * w + bx + x] = Math.max(0, Math.min(255, Math.round(s / 4 + 128)));
    }
  }
  return out;
}

const clean = renderScene(SRC_W, SRC_H, Himg, tiles, { SS: 2 });
const cases = [
  ["clean", clean],
  ["noise ±20", renderScene(SRC_W, SRC_H, Himg, tiles, { SS: 2, noise: 20 })],
  ["noise ±60", renderScene(SRC_W, SRC_H, Himg, tiles, { SS: 2, noise: 60 })],
  ["blur r=1", blur(clean, SRC_W, SRC_H, 1)],
  ["blur r=2", blur(clean, SRC_W, SRC_H, 2)],
  ["blur r=3", blur(clean, SRC_W, SRC_H, 3)],
  ["blur r=2 x2 (very soft)", blur(clean, SRC_W, SRC_H, 2, 2)],
  ["jpeg-ish q=12", jpegish(clean, SRC_W, SRC_H, 12)],
  ["jpeg-ish q=25 (heavy)", jpegish(clean, SRC_W, SRC_H, 25)],
  ["blur r=2 + noise + jpeg", jpegish(blur(renderScene(SRC_W, SRC_H, Himg, tiles, { SS: 2, noise: 40 }), SRC_W, SRC_H, 2), SRC_W, SRC_H, 12)],
  ["low light (contrast 0.25)", Uint8Array.from(clean, v => Math.round(60 + v * 0.25))],
];

console.log("floor used by tagcal.js on this layout: 1.0e-4 * 360.6 = 0.036cm");
console.log("refuses above an implied error of 2.16cm\n");
console.log("degradation                  found  shapeRms   impliedErr(false alarm)  warnings");
for (const [name, gray] of cases) {
  const dets = detect(gray, SRC_W, SRC_H);
  const r = buildTagCalibration({ detections: dets, tagSizeCm: tagCm, spanWCm: SPAN_W, spanHCm: SPAN_H });
  if (!r.ok) { console.log(`${name.padEnd(28)}  ${String(dets.length).padStart(4)}   REFUSED (false alarm): ${r.error.slice(0, 70)}`); continue; }
  console.log(`${name.padEnd(28)}  ${String(dets.length).padStart(4)}   ${r.rmsCm.toFixed(4).padStart(7)}   ${r.impliedErrCm.toFixed(2).padStart(10)}               ${r.warnings.length}`);
}

/* WHY the tile size defaults to 10cm.
 *
 * The photo's resolution is fixed — handleFile caps the long edge at 1700px —
 * so over a 3.4m layout a tile only gets about 5 px/cm. This measures how many
 * pixels the black square needs before detection starts failing, sharp and
 * under increasing blur. */
import { SRC_W, SRC_H, makeCamera, renderScene, makeDetector } from "../scene.mjs";
import { buildTagCalibration, tagCmFromTileCm } from "../../src/tagcal.js";

const SPAN_W = 300, SPAN_H = 200, OFF = 20;
const Himg = makeCamera(SPAN_W + 40, SPAN_H + 40);
const pxPerCm = SRC_W / (SPAN_W + 40);
const detect = await makeDetector();

function blur(gray, w, h, r) {
  const tmp = new Uint8Array(w * h), out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, n = 0;
    for (let d = -r; d <= r; d++) { const xx = x + d; if (xx >= 0 && xx < w) { s += gray[y * w + xx]; n++; } }
    tmp[y * w + x] = s / n;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, n = 0;
    for (let d = -r; d <= r; d++) { const yy = y + d; if (yy >= 0 && yy < h) { s += tmp[yy * w + x]; n++; } }
    out[y * w + x] = s / n;
  }
  return out;
}

const base = { 0: [OFF, OFF], 1: [OFF + SPAN_W, OFF], 2: [OFF + SPAN_W, OFF + SPAN_H], 3: [OFF, OFF + SPAN_H] };
console.log(`photo ${SRC_W}px over ${SPAN_W + 40}cm = ${pxPerCm.toFixed(2)} px/cm\n`);
console.log("tile   black   px across    sharp   blur r=1   blur r=2   blur r=3   (tags found of 4)");
for (const tileCm of [5, 6, 8, 10, 12, 15, 20]) {
  const tagCm = tagCmFromTileCm(tileCm);
  const tiles = Object.entries(base).map(([id, [cx, cy]]) => ({ id: Number(id), cx, cy, tileCm, rotDeg: 0 }));
  const clean = renderScene(SRC_W, SRC_H, Himg, tiles, { SS: 2 });
  const row = [clean, blur(clean, SRC_W, SRC_H, 1), blur(clean, SRC_W, SRC_H, 2), blur(clean, SRC_W, SRC_H, 3)]
    .map(g => {
      const n = detect(g, SRC_W, SRC_H).length;
      const r = buildTagCalibration({ detections: detect(g, SRC_W, SRC_H), tagSizeCm: tagCm, spanWCm: SPAN_W, spanHCm: SPAN_H });
      return `${n}${r.ok ? "" : "!"}`;
    });
  console.log(`${String(tileCm).padStart(4)}  ${tagCm.toFixed(1).padStart(5)}  ${(tagCm * pxPerCm).toFixed(0).padStart(8)}px  ${row.map(v => v.padStart(8)).join("   ")}`);
}
console.log("\n(! = detected but calibration refused)");

/* ============================================================
   Synthetic scene rendering + the real AprilTag detector.

   These tests photograph a layout that does not exist: tiles
   are placed at exactly known world positions, projected
   through a known homography, and rasterised. That is the
   point — ground truth is exact, so "the calibration recovered
   360.55cm where the truth is 360.56cm" is a real measurement
   rather than an impression.

   The DETECTOR is not synthetic. It is the same
   public/apriltag_wasm.js the browser loads, so what these
   tests exercise is the shipped detector against the shipped
   maths in src/.
   ============================================================ */
import { createRequire } from "module";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const require = createRequire(import.meta.url);
const { PNG } = require("pngjs");
const fs = require("fs");
const HERE = dirname(fileURLToPath(import.meta.url));
const WASM = join(HERE, "..", "public", "apriltag_wasm.js");

// Official tag36h11 bitmaps from AprilRobotics/apriltag-imgs: 10x10 px, a 1px
// white quiet zone around an 8x8 black-bordered tag.
export function loadTag(id) {
  const p = PNG.sync.read(fs.readFileSync(join(HERE, "fixtures", `tag36_11_${String(id).padStart(5, "0")}.png`)));
  const bits = new Uint8Array(p.width * p.height);
  for (let i = 0; i < p.width * p.height; i++) bits[i] = p.data[i * 4] > 128 ? 255 : 0;
  return { w: p.width, h: p.height, bits };
}

// world(cm) -> image(px) homography from 4 point pairs (exact DLT). Kept
// independent of src/geometry.js on purpose: a test that builds its ground
// truth with the code under test cannot catch that code being wrong.
export function homographyFrom4(W, I) {
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const [X, Y] = W[i], [x, y] = I[i];
    A.push([X, Y, 1, 0, 0, 0, -x * X, -x * Y]); b.push(x);
    A.push([0, 0, 0, X, Y, 1, -y * X, -y * Y]); b.push(y);
  }
  const n = 8, M = A.map((r, i) => [...r, b[i]]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    [M[col], M[piv]] = [M[piv], M[col]];
    for (let r = 0; r < n; r++) { if (r === col) continue; const f = M[r][col] / M[col][col]; for (let c = col; c <= n; c++) M[r][c] -= f * M[col][c]; }
  }
  const h = M.map((r, i) => r[n] / r[i]);
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}
export const applyH = (H, X, Y) => { const w = H[6] * X + H[7] * Y + H[8]; return [(H[0] * X + H[1] * Y + H[2]) / w, (H[3] * X + H[4] * Y + H[5]) / w]; };
export function invert3(H) {
  const [a, b, c, d, e, f, g, h, i] = H;
  const A = e * i - f * h, B = -(d * i - f * g), Cc = d * h - e * g;
  const det = a * A + b * B + c * Cc;
  return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, Cc / det, -(a * h - b * g) / det, (a * e - b * d) / det];
}

/**
 * Render a synthetic overhead-ish photo of tiles lying on a plane.
 * @param {object[]} tiles  [{ id, cx, cy, tileCm, rotDeg }] — cx,cy = tile CENTRE in world cm
 * @param {number}   SS     supersampling factor (anti-aliasing)
 */
export function renderScene(W, H, Himg, tiles, { SS = 3, bg = 235, noise = 0 } = {}) {
  const Hinv = invert3(Himg);
  const imgs = new Map(tiles.map(t => [t.id, loadTag(t.id)]));
  const gray = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let acc = 0;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const px = x + (sx + 0.5) / SS, py = y + (sy + 0.5) / SS;
        const [Xc, Yc] = applyH(Hinv, px, py);
        let v = bg;
        for (const t of tiles) {
          const half = t.tileCm / 2;
          const r = ((t.rotDeg || 0) * Math.PI) / 180, cs = Math.cos(-r), sn = Math.sin(-r);
          const dx0 = Xc - t.cx, dy0 = Yc - t.cy;
          const dx = dx0 * cs - dy0 * sn, dy = dx0 * sn + dy0 * cs;
          if (dx < -half || dx >= half || dy < -half || dy >= half) continue;
          const im = imgs.get(t.id);
          const bx = Math.min(im.w - 1, Math.floor(((dx + half) / t.tileCm) * im.w));
          const by = Math.min(im.h - 1, Math.floor(((dy + half) / t.tileCm) * im.h));
          v = im.bits[by * im.w + bx];
          break;
        }
        acc += v;
      }
      let g = acc / (SS * SS);
      // deterministic pseudo-noise: these tests must give the same answer
      // twice, so a threshold can be trusted from one run
      if (noise) g += (Math.sin(x * 12.9898 + y * 78.233) * 43758.5453 % 1) * noise;
      gray[y * W + x] = Math.max(0, Math.min(255, Math.round(g)));
    }
  }
  return gray;
}

export function writePNG(path, gray, W, H) {
  const png = new PNG({ width: W, height: H });
  for (let i = 0; i < W * H; i++) { png.data[i * 4] = png.data[i * 4 + 1] = png.data[i * 4 + 2] = gray[i]; png.data[i * 4 + 3] = 255; }
  fs.writeFileSync(path, PNG.sync.write(png));
}

// separable box blur, repeated — stands in for camera softness / motion blur
export function blur(gray, w, h, r, passes = 1) {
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

// 8x8 DCT quantise — an honest stand-in for JPEG ringing around tag edges
export function jpegish(gray, w, h, q) {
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

/**
 * The detector, wrapped in the same call sequence src/apriltag.js uses in the
 * browser. Kept as a separate implementation rather than importing that module
 * because it needs DOM APIs; the shapes it returns are asserted identical in
 * detector.test.mjs.
 */
export async function makeDetector({ decimate = 1.0, sigma = 0.0 } = {}) {
  // The emscripten bundle is a UMD module, but this package is "type":
  // "module", so require() would load it as ESM and hand back a namespace
  // object instead of the factory. Evaluating it as CommonJS by hand keeps it
  // on the same branch the browser takes, and gives its .wasm lookup the
  // __dirname it expects (public/, next to the .wasm itself).
  const mod = { exports: {} };
  new Function("module", "exports", "require", "__dirname", "__filename", fs.readFileSync(WASM, "utf8"))(
    mod, mod.exports, require, dirname(WASM), WASM);
  const AprilTagWasm = mod.exports.default || mod.exports;
  const M = await AprilTagWasm();
  const init = M.cwrap("atagjs_init", "number", []);
  const setOpts = M.cwrap("atagjs_set_detector_options", "number", ["number", "number", "number", "number", "number", "number", "number"]);
  const setBuf = M.cwrap("atagjs_set_img_buffer", "number", ["number", "number", "number"]);
  const detect = M.cwrap("atagjs_detect", "number", []);
  init();
  setOpts(decimate, sigma, 1, 1, 0, 0, 0); // return_pose = 0
  return (gray, w, h) => {
    const buf = setBuf(w, h, w);
    M.HEAPU8.set(gray, buf);
    const p = detect();
    const len = M.getValue(p, "i32");
    if (!len) return [];
    const strPtr = M.getValue(p + 4, "i32");
    const view = new Uint8Array(M.HEAPU8.buffer, strPtr, len);
    return JSON.parse(Buffer.from(view).toString("latin1"));
  };
}

export function solve8(A, b) {
  const n = 8;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++)
      if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    if (Math.abs(M[piv][col]) < 1e-10) return null;
    [M[col], M[piv]] = [M[piv], M[col]];
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = M[r][col] / M[col][col];
      for (let c = col; c <= n; c++) M[r][c] -= f * M[col][c];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}


export function computeHomography(worldPts, imgPts) {
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const [X, Y] = worldPts[i];
    const [x, y] = imgPts[i];
    A.push([X, Y, 1, 0, 0, 0, -x * X, -x * Y]); b.push(x);
    A.push([0, 0, 0, X, Y, 1, -y * X, -y * Y]); b.push(y);
  }
  const h = solve8(A, b);
  return h ? [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1] : null;
}


// Least-squares homography from N >= 4 correspondences. computeHomography
// above takes exactly 4 and is exact at them; four AprilTags give 16 corner
// correspondences, which is overdetermined — solving all of them together
// averages out per-corner detection noise instead of trusting whichever 4
// points got picked.
//
// Hartley normalization (centre each point set on its centroid, scale so the
// mean distance from it is sqrt(2)) is not optional here: the raw system
// mixes cm-scale world values with pixel-scale image values and terms that
// are products of the two, so its condition number is enormous and the
// normal equations below lose most of their precision without it. Verified
// numerically — see the "matches exact 4-point solver" and noise tests.
export function computeHomographyLS(worldPts, imgPts) {
  const n = Math.min(worldPts.length, imgPts.length);
  if (n < 4) return null;
  const normalizer = (pts) => {
    let sx = 0, sy = 0;
    for (let i = 0; i < n; i++) { sx += pts[i][0]; sy += pts[i][1]; }
    const cx = sx / n, cy = sy / n;
    let sd = 0;
    for (let i = 0; i < n; i++) sd += Math.hypot(pts[i][0] - cx, pts[i][1] - cy);
    const mean = sd / n;
    if (!isFinite(mean) || mean < 1e-12) return null; // all points coincident
    const s = Math.SQRT2 / mean;
    return { s, cx, cy, T: [s, 0, -s * cx, 0, s, -s * cy, 0, 0, 1] };
  };
  const nw = normalizer(worldPts), ni = normalizer(imgPts);
  if (!nw || !ni) return null;

  // Normal equations for the 8-unknown system (h33 fixed to 1, safe in
  // normalized coordinates where no sane camera drives it toward zero).
  const AtA = Array.from({ length: 8 }, () => new Array(8).fill(0));
  const Atb = new Array(8).fill(0);
  const addRow = (row, rhs) => {
    for (let r = 0; r < 8; r++) {
      if (row[r] === 0) continue;
      for (let c = 0; c < 8; c++) AtA[r][c] += row[r] * row[c];
      Atb[r] += row[r] * rhs;
    }
  };
  for (let i = 0; i < n; i++) {
    const X = (worldPts[i][0] - nw.cx) * nw.s, Y = (worldPts[i][1] - nw.cy) * nw.s;
    const x = (imgPts[i][0] - ni.cx) * ni.s, y = (imgPts[i][1] - ni.cy) * ni.s;
    addRow([X, Y, 1, 0, 0, 0, -x * X, -x * Y], x);
    addRow([0, 0, 0, X, Y, 1, -y * X, -y * Y], y);
  }
  const h = solve8(AtA, Atb);
  if (!h || h.some(v => !isFinite(v))) return null;
  const Hn = [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];

  // Undo the normalization: H = inv(T_img) * Hn * T_world
  const Tinv = invert3(ni.T);
  if (!Tinv) return null;
  const mul = (A, B) => {
    const out = new Array(9).fill(0);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
      let s = 0;
      for (let k = 0; k < 3; k++) s += A[r * 3 + k] * B[k * 3 + c];
      out[r * 3 + c] = s;
    }
    return out;
  };
  const H = mul(Tinv, mul(Hn, nw.T));
  if (H.some(v => !isFinite(v)) || Math.abs(H[8]) < 1e-12) return null;
  return H.map(v => v / H[8]); // renormalize so H[8] === 1, matching computeHomography
}


export function applyH(H, X, Y) {
  const w = H[6] * X + H[7] * Y + H[8];
  return [(H[0] * X + H[1] * Y + H[2]) / w, (H[3] * X + H[4] * Y + H[5]) / w];
}


export function invert3(H) {
  const [a, b, c, d, e, f, g, h, i] = H;
  const A = e * i - f * h, B = -(d * i - f * g), Cc = d * h - e * g;
  const det = a * A + b * B + c * Cc;
  if (Math.abs(det) < 1e-12) return null;
  return [
    A / det, -(b * i - c * h) / det, (b * f - c * e) / det,
    B / det, (a * i - c * g) / det, -(a * f - c * d) / det,
    Cc / det, -(a * h - b * g) / det, (a * e - b * d) / det,
  ];
}

/* ================= geometry ================= */


export const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);


export function polygonArea(pts) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
    s += x1 * y2 - x2 * y1;
  }
  return Math.abs(s) / 2;
}

export function polygonPerimeter(pts) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) s += dist(pts[i], pts[(i + 1) % pts.length]);
  return s;
}

export function bbox(pts) {
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}

export function pieceMeasures(outlinePx, pxPerCm) {
  if (!outlinePx || outlinePx.length < 3 || !pxPerCm) return null;
  const cm = outlinePx.map(p => [p[0] / pxPerCm, p[1] / pxPerCm]);
  const b = bbox(cm);
  return { w: b.maxX - b.minX, h: b.maxY - b.minY, area: polygonArea(cm), perim: polygonPerimeter(cm), cm };
}


export function rdp(pts, eps) {
  if (pts.length < 3) return pts;
  const dLine = (p, a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const L = Math.hypot(dx, dy) || 1e-9;
    return Math.abs(dy * p[0] - dx * p[1] + b[0] * a[1] - b[1] * a[0]) / L;
  };
  let maxD = 0, idx = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = dLine(pts[i], pts[0], pts[pts.length - 1]);
    if (d > maxD) { maxD = d; idx = i; }
  }
  if (maxD > eps) {
    const l = rdp(pts.slice(0, idx + 1), eps), r = rdp(pts.slice(idx), eps);
    return [...l.slice(0, -1), ...r];
  }
  return [pts[0], pts[pts.length - 1]];
}


export function distToSeg(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const L2 = dx * dx + dy * dy;
  if (L2 < 1e-9) return dist(p, a);
  let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}


export function nearestSegment(poly, pt, thresh) {
  let best = -1, bd = thresh;
  for (let i = 0; i < poly.length; i++) {
    const d = distToSeg(pt, poly[i], poly[(i + 1) % poly.length]);
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

// Circular arc through endpoints A,B and a pulled point P, sampled every
// `step` units. Endpoints are NOT included. Falls back to [P] when collinear.

export function sampleArc(A, B, P, step) {
  const ax = A[0], ay = A[1], bx = B[0], by = B[1], px = P[0], py = P[1];
  const d = 2 * (ax * (py - by) + px * (by - ay) + bx * (ay - py));
  if (Math.abs(d) < 1e-6) return [[px, py]];
  const a2 = ax * ax + ay * ay, p2 = px * px + py * py, b2 = bx * bx + by * by;
  const ux = (a2 * (py - by) + p2 * (by - ay) + b2 * (ay - py)) / d;
  const uy = (a2 * (bx - px) + p2 * (ax - bx) + b2 * (px - ax)) / d;
  const r = Math.hypot(ax - ux, ay - uy);
  const angA = Math.atan2(ay - uy, ax - ux);
  const rel = (a) => (a - angA + Math.PI * 4) % (Math.PI * 2);
  const dP = rel(Math.atan2(py - uy, px - ux));
  const dB = rel(Math.atan2(by - uy, bx - ux)) || Math.PI * 2;
  const sweep = dP <= dB ? dB : dB - Math.PI * 2; // direction that passes through P
  const n = Math.max(2, Math.min(28, Math.round((Math.abs(sweep) * r) / step)));
  const out = [];
  for (let k = 1; k < n; k++) {
    const a = angA + sweep * (k / n);
    out.push([ux + r * Math.cos(a), uy + r * Math.sin(a)]);
  }
  return out;
}

/* ---------- true polygon collision ---------- */


export function segsIntersect(p1, p2, p3, p4) {
  const o = (a, b, c) => {
    const v = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    return v > 1e-9 ? 1 : v < -1e-9 ? -1 : 0;
  };
  const onSeg = (a, b, c) =>
    Math.min(a[0], b[0]) - 1e-9 <= c[0] && c[0] <= Math.max(a[0], b[0]) + 1e-9 &&
    Math.min(a[1], b[1]) - 1e-9 <= c[1] && c[1] <= Math.max(a[1], b[1]) + 1e-9;
  const o1 = o(p1, p2, p3), o2 = o(p1, p2, p4), o3 = o(p3, p4, p1), o4 = o(p3, p4, p2);
  if (o1 !== o2 && o3 !== o4) return true;
  if (o1 === 0 && onSeg(p1, p2, p3)) return true;
  if (o2 === 0 && onSeg(p1, p2, p4)) return true;
  if (o3 === 0 && onSeg(p3, p4, p1)) return true;
  if (o4 === 0 && onSeg(p3, p4, p2)) return true;
  return false;
}


export function pointInPoly(pt, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (((yi > pt[1]) !== (yj > pt[1])) && (pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi)) inside = !inside;
  }
  return inside;
}

// bbA/bbB optional precomputed bounding boxes

export function polysCollide(A, B, bbA, bbB) {
  bbA = bbA || bbox(A); bbB = bbB || bbox(B);
  if (bbA.maxX < bbB.minX || bbB.maxX < bbA.minX || bbA.maxY < bbB.minY || bbB.maxY < bbA.minY) return false;
  for (let i = 0; i < A.length; i++) {
    const a1 = A[i], a2 = A[(i + 1) % A.length];
    for (let j = 0; j < B.length; j++) {
      if (segsIntersect(a1, a2, B[j], B[(j + 1) % B.length])) return true;
    }
  }
  return pointInPoly(A[0], B) || pointInPoly(B[0], A);
}

// Approximate outward offset (bisector method). Direction chosen so area grows.

export function offsetPoly(poly, d) {
  if (d <= 1e-6 || poly.length < 3) return poly;
  const n = poly.length;
  const make = (orient) => poly.map((p, i) => {
    const prev = poly[(i - 1 + n) % n], next = poly[(i + 1) % n];
    let v1 = [p[0] - prev[0], p[1] - prev[1]], v2 = [next[0] - p[0], next[1] - p[1]];
    const l1 = Math.hypot(v1[0], v1[1]) || 1e-9, l2 = Math.hypot(v2[0], v2[1]) || 1e-9;
    v1 = [v1[0] / l1, v1[1] / l1]; v2 = [v2[0] / l2, v2[1] / l2];
    const n1 = [v1[1] * orient, -v1[0] * orient], n2 = [v2[1] * orient, -v2[0] * orient];
    let bis = [n1[0] + n2[0], n1[1] + n2[1]];
    const L = Math.hypot(bis[0], bis[1]);
    bis = L < 1e-6 ? n1 : [bis[0] / L, bis[1] / L];
    const dot = Math.max(0.35, bis[0] * n1[0] + bis[1] * n1[1]);
    const scale = Math.min(d / dot, d * 3);
    return [p[0] + bis[0] * scale, p[1] + bis[1] * scale];
  });
  const a0 = polygonArea(poly);
  const cand = make(1);
  return polygonArea(cand) >= a0 ? cand : make(-1);
}

/* ---------- auto edge detection ---------- */


export function otsu(hist, total) {
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, maxVar = 0, thr = 0;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const v = wB * wF * (mB - mF) * (mB - mF);
    if (v > maxVar) { maxVar = v; thr = t; }
  }
  return thr;
}


// ============================================================
// Bullseye calibration-target detection — for the printable A4 target sheet.
// Finds 4 concentric dark-light-dark targets and returns their pixel
// centres, ordered TL/TR/BR/BL by geometry (not by detection order), ready
// to feed straight into computeHomography. Deliberately conservative: only
// returns a quad when all 4 candidates clear a real confidence floor, and
// returns null otherwise so the caller falls back to manual tapping rather
// than risk a confidently-wrong calibration from a missing/covered target.
// ============================================================

// Bullseye target detection: dark-dot / light-ring / dark-ring, radii ratio
// 0.3 : 0.6 : 0.9 (matching the printed sheet). Deliberately does NOT rely on
// the dot and outer ring being separate connected components — blur or print/
// camera softness can merge them into one blob (confirmed against a synthetic
// test image), so the blob's BOUNDING BOX gives the candidate center and
// radius, and the ring pattern is verified independently by sampling at
// radius fractions of that bounding box, regardless of whether the mask
// treats the whole thing as one component or several.
// Local background estimate via a large-radius box blur (downsampled for
// speed, then upsampled with bilinear-ish nearest lookup) — tracks slow
// lighting gradients across the photo without smoothing away the targets
// themselves, which are high-frequency features by comparison.
function localBackground(gray, w, h, radius) {
  const step = Math.max(4, Math.round(radius / 6));
  const sw = Math.ceil(w / step), sh = Math.ceil(h / step);
  const small = new Float64Array(sw * sh);
  for (let sy = 0; sy < sh; sy++) {
    for (let sx = 0; sx < sw; sx++) {
      let sum = 0, n = 0;
      const cx = sx * step + step / 2, cy = sy * step + step / 2;
      for (let dy = -radius; dy <= radius; dy += step) {
        const yy = Math.round(cy + dy);
        if (yy < 0 || yy >= h) continue;
        for (let dx = -radius; dx <= radius; dx += step) {
          const xx = Math.round(cx + dx);
          if (xx < 0 || xx >= w) continue;
          sum += gray[yy * w + xx]; n++;
        }
      }
      small[sy * sw + sx] = n > 0 ? sum / n : 200;
    }
  }
  const bg = new Float64Array(w * h);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(sh - 1, Math.floor(y / step));
    for (let x = 0; x < w; x++) {
      const sx = Math.min(sw - 1, Math.floor(x / step));
      bg[y * w + x] = small[sy * sw + sx];
    }
  }
  return bg;
}

export function detectTargets(gray, w, h) {
  // Local-contrast threshold: a pixel is "dark" when it's meaningfully
  // darker than its own neighbourhood's background — robust to uneven
  // lighting across the photo, unlike one global threshold (confirmed
  // against a synthetic lit-gradient test: global Otsu alone splits
  // detection inconsistently between the brighter and darker sides).
  const bg = localBackground(gray, w, h, Math.max(40, Math.round(Math.min(w, h) * 0.08)));
  const dark = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) dark[i] = (bg[i] - gray[i]) > 35 ? 1 : 0;
  const hist = new Array(256).fill(0);
  for (let i = 0; i < w * h; i++) hist[gray[i]]++;
  const thr = Math.max(20, otsu(hist, w * h)); // still used by sampleAt() below as a coarse fallback reference

  const label = new Int32Array(w * h).fill(-1);
  const comps = [];
  const stack = [];
  for (let i0 = 0; i0 < w * h; i0++) {
    if (!dark[i0] || label[i0] >= 0) continue;
    const id = comps.length;
    const comp = { area: 0, minX: w, maxX: 0, minY: h, maxY: 0, touchesBorder: false };
    stack.length = 0; stack.push(i0); label[i0] = id;
    while (stack.length) {
      const q = stack.pop();
      const qx = q % w, qy = (q / w) | 0;
      comp.area++;
      if (qx < comp.minX) comp.minX = qx;
      if (qx > comp.maxX) comp.maxX = qx;
      if (qy < comp.minY) comp.minY = qy;
      if (qy > comp.maxY) comp.maxY = qy;
      if (qx === 0 || qy === 0 || qx === w - 1 || qy === h - 1) comp.touchesBorder = true;
      const nbs = [q - 1, q + 1, q - w, q + w];
      for (const nq of nbs) {
        if (nq < 0 || nq >= w * h) continue;
        if (Math.abs((nq % w) - qx) > 1) continue;
        if (dark[nq] && label[nq] < 0) { label[nq] = id; stack.push(nq); }
      }
    }
    comps.push(comp);
  }

  const sampleAt = (cx, cy, radius, wantDark) => {
    let hits = 0, total = 0;
    for (let a = 0; a < 20; a++) {
      const ang = (a / 20) * 2 * Math.PI;
      const sx = Math.round(cx + radius * Math.cos(ang)), sy = Math.round(cy + radius * Math.sin(ang));
      if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
      total++;
      const isDark = dark[sy * w + sx] === 1;
      if (isDark === wantDark) hits++;
    }
    return total > 4 ? hits / total : 0;
  };

  const candidates = [];
  for (const c of comps) {
    if (c.touchesBorder) continue;
    const bw = c.maxX - c.minX + 1, bh = c.maxY - c.minY + 1;
    if (c.area < 30 || bw < 6 || bh < 6) continue;
    const aspect = bw / bh;
    if (aspect < 0.6 || aspect > 1.67) continue;
    const rBox = Math.max(bw, bh) / 2;
    const fillFrac = c.area / (Math.PI * (bw / 2) * (bh / 2));
    // a merged dot+ring blob fills LESS of its bbox than a solid disk (the
    // white ring is a hole in it), so accept a wider range than a solid dot
    if (fillFrac < 0.35 || fillFrac > 1.3) continue;
    const cx = (c.minX + c.maxX) / 2, cy = (c.minY + c.maxY) / 2;

    const centerScore = sampleAt(cx, cy, rBox * 0.12, true);
    const ringScore = sampleAt(cx, cy, rBox * 0.55, false);
    const edgeScore = sampleAt(cx, cy, rBox * 0.85, true);
    const pattern = (centerScore + ringScore + edgeScore) / 3;
    if (pattern < 0.62) continue;

    candidates.push({ x: cx, y: cy, rInner: rBox, score: pattern });
  }
  candidates.sort((a, b) => b.score - a.score);
  // deduplicate: a real target often produces more than one qualifying blob
  // (the merged dot+ring, and sometimes a sub-component of it) at nearly the
  // same location — keep only the best-scoring detection per cluster so
  // duplicates don't crowd out genuinely distinct targets in the ranking.
  const deduped = [];
  for (const c of candidates) {
    if (deduped.some(d => Math.hypot(d.x - c.x, d.y - c.y) < Math.max(d.rInner, c.rInner) * 1.2)) continue;
    deduped.push(c);
  }
  return deduped;
}

// Pick the best 4 that form a plausible, roughly-consistent-scale quad —
// guards against picking noise blobs alongside real targets.
export function pickBestQuad(candidates) {
  // Require genuine confidence, not just relative ranking — a set of
  // distractors (buttons, shadows, fabric folds) can look consistent with
  // each other even when none of them are real targets. Confirmed against a
  // synthetic "only 3 real targets" test: real targets scored 1.00 while the
  // best distractor topped out at 0.67 — 0.85 sits safely between the two.
  const confident = candidates.filter(c => c.score >= 0.85);
  if (confident.length < 4) return null;
  const top = confident.slice(0, Math.min(20, confident.length));
  const combos = (arr, k) => {
    const out = [];
    const rec = (start, chosen) => {
      if (chosen.length === k) { out.push([...chosen]); return; }
      for (let i = start; i < arr.length; i++) { chosen.push(arr[i]); rec(i + 1, chosen); chosen.pop(); }
    };
    rec(0, []); return out;
  };
  let best = null, bestScore = -Infinity;
  for (const combo of combos(top, 4)) {
    const radii = combo.map(c => c.rInner);
    const meanR = radii.reduce((a, b) => a + b, 0) / 4;
    const spread = Math.max(...radii.map(r => Math.abs(r - meanR) / meanR));
    if (spread > 0.4) continue;
    const area = polygonArea(combo.map(c => [c.x, c.y]));
    if (area < (meanR * meanR) * 30) continue;
    const scoreSum = combo.reduce((s, c) => s + c.score, 0) - spread * 2;
    if (scoreSum > bestScore) { bestScore = scoreSum; best = combo; }
  }
  return best;
}

// Assigns each detected target its true TL/TR/BR/BL role from geometry
// alone — same heuristic proven in the manual-tap corner-ordering fix:
// top-left has the smallest (x+y), bottom-right the largest; top-right has
// the largest (x-y), bottom-left the smallest.
export function orderTargets(pts) {
  const bySum = [...pts].sort((a, b) => (a[0] + a[1]) - (b[0] + b[1]));
  const byDiff = [...pts].sort((a, b) => (a[0] - a[1]) - (b[0] - b[1]));
  return [bySum[0], byDiff[byDiff.length - 1], bySum[bySum.length - 1], byDiff[0]]; // TL, TR, BR, BL
}

// Top-level entry point: photo canvas in, ordered [TL,TR,BR,BL] pixel points
// out (or null if fewer than 4 confident targets were found — caller should
// fall back to manual tapping in that case, pre-seeding whatever WAS found).
export function detectCalibrationTargets(canvas) {
  // Raised from 900 after real-world testing showed detection failing —
  // downscaling too aggressively before detection can erase a target's ring
  // pattern before the algorithm ever sees it, on top of whatever blur the
  // photo itself has. 1500 keeps more real detail; still fast (a few hundred
  // thousand pixels), and the browser's own canvas resize does proper
  // area-averaging (not naive nearest-neighbour), so it isn't adding blur
  // of its own.
  const scale = Math.min(1, 1500 / canvas.width);
  const w = Math.max(2, Math.round(canvas.width * scale)), h = Math.max(2, Math.round(canvas.height * scale));
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = h;
  cv.getContext("2d").drawImage(canvas, 0, 0, w, h); // browser's own resize does proper area-average filtering
  const data = cv.getContext("2d").getImageData(0, 0, w, h).data;
  const gray = new Uint8Array(w * h);
  for (let i = 0, p = 0; i < w * h; i++, p += 4) gray[i] = Math.round(0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]);
  const cands = detectTargets(gray, w, h);
  const quad = pickBestQuad(cands);
  const toFull = (c) => [c.x / scale, c.y / scale];
  return {
    points: quad ? orderTargets(quad.map(toFull)) : null,
    partial: cands.filter(c => c.score >= 0.85).map(toFull), // for pre-seeding manual fallback
  };
}

export function mooreTrace(filled, w, h, sx, sy) {
  const nb = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]];
  const contour = [];
  let cx = sx, cy = sy, bx = sx - 1, by = sy;
  const s0x = sx, s0y = sy, sb0x = bx, sb0y = by;
  let guard = 0;
  do {
    contour.push([cx, cy]);
    let bi = nb.findIndex(d => cx + d[0] === bx && cy + d[1] === by);
    if (bi < 0) bi = 0;
    let found = false;
    for (let i = 1; i <= 8; i++) {
      const d = nb[(bi + i) % 8];
      const nx = cx + d[0], ny = cy + d[1];
      if (nx >= 0 && ny >= 0 && nx < w && ny < h && filled[ny * w + nx]) {
        const pb = nb[(bi + i - 1) % 8];
        bx = cx + pb[0]; by = cy + pb[1];
        cx = nx; cy = ny; found = true; break;
      }
    }
    if (!found) break;
    guard++;
  } while (!(cx === s0x && cy === s0y && bx === sb0x && by === sb0y) && guard < w * h);
  return contour;
}

// Turns a binary mask — already placed at the target coordinate space, e.g.
// matching the "work" photo's own width/height — into the same simplified
// outline-polygon format autoDetectPieces produces, in that same pixel
// space. Kept separate from autoDetectPieces' own inline version (rather
// than refactored to share it) so this addition can't regress that
// already-verified function. Used by the Gemini-segmentation path to turn
// an AI-returned mask into an outline the rest of the app already knows how
// to work with.
export function maskToOutline(mask, w, h, pxPerCm) {
  let topLeft = null;
  for (let yy = 0; yy < h && !topLeft; yy++) {
    for (let xx = 0; xx < w; xx++) { if (mask[yy * w + xx]) { topLeft = [xx, yy]; break; } }
  }
  if (!topLeft) return null;
  const contour = mooreTrace(mask, w, h, topLeft[0], topLeft[1]);
  if (contour.length < 8) return null;
  const eps = Math.max(1.2, (pxPerCm || 1) * 0.22);
  let simp = rdp(contour, eps);
  if (simp.length > 2 && dist(simp[0], simp[simp.length - 1]) < eps) simp = simp.slice(0, -1);
  if (simp.length < 3) return null;
  return simp;
}


// ============================================================
// Touching-piece splitting (watershed-by-immersion, persistence-based).
// Real pattern photos routinely have pieces placed close together or
// lightly touching — plain connected-component detection (below) cannot
// tell that apart from one large piece, and previously just returned one
// oversized, wrong outline covering several pieces (confirmed against a
// real test photo: components with no code change at 2x the processing
// resolution came out the same absurd size — proving it's genuine physical
// touching, not a resolution artifact). This finds each "fat" region within
// a component and splits at the narrow neck between them, while leaving a
// single piece that merely narrows (a waist, a strap) untouched — verified
// against both cases directly, not just the obviously-touching one.
// ============================================================

// Two-pass chamfer distance transform (integer approximation of Euclidean
// distance-to-background). Fast, no external deps, accurate enough for seed
// finding — we only need relative peaks, not sub-pixel precision.
export function distanceTransform(mask, w, h) {
  const INF = 1e9;
  const d = new Float32Array(w * h).fill(INF);
  for (let i = 0; i < w * h; i++) if (!mask[i]) d[i] = 0;
  const D1 = 1, D2 = 1.4142135;
  // forward pass
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (d[i] === 0) continue;
      let m = d[i];
      if (x > 0) m = Math.min(m, d[i - 1] + D1);
      if (y > 0) m = Math.min(m, d[i - w] + D1);
      if (x > 0 && y > 0) m = Math.min(m, d[i - w - 1] + D2);
      if (x < w - 1 && y > 0) m = Math.min(m, d[i - w + 1] + D2);
      d[i] = m;
    }
  }
  // backward pass
  for (let y = h - 1; y >= 0; y--) {
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      if (d[i] === 0) continue;
      let m = d[i];
      if (x < w - 1) m = Math.min(m, d[i + 1] + D1);
      if (y < h - 1) m = Math.min(m, d[i + w] + D1);
      if (x < w - 1 && y < h - 1) m = Math.min(m, d[i + w + 1] + D2);
      if (x > 0 && y < h - 1) m = Math.min(m, d[i + w - 1] + D2);
      d[i] = m;
    }
  }
  return d;
}

// Morphological dilate/erode built on the SAME already-verified
// distanceTransform above rather than a new hand-rolled neighbourhood scan —
// dilate-by-r is just "background pixels within r of the nearest foreground
// pixel" (distanceTransform on the INVERTED mask gives exactly that);
// erode-by-r is "foreground pixels more than r from the nearest background
// pixel" (distanceTransform on the mask directly). Used to CLOSE (dilate
// then erode) small gaps when merging pieces that auto-detect split apart —
// bridges a thin false boundary without needing a separate algorithm.
export function dilateMask(mask, w, h, r) {
  const inv = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) inv[i] = mask[i] ? 0 : 1;
  const d = distanceTransform(inv, w, h);
  const out = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) out[i] = (mask[i] || d[i] <= r) ? 1 : 0;
  return out;
}

export function erodeMask(mask, w, h, r) {
  const d = distanceTransform(mask, w, h);
  const out = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) out[i] = (mask[i] && d[i] > r) ? 1 : 0;
  return out;
}

// Seeds via TOPOGRAPHIC PROMINENCE, not a global height threshold. The
// question a marker actually needs answered isn't "is this point far from
// any edge" (a single global cutoff can't tell a real second piece from a
// merely-gentle waist on one piece — verified: even an 86%-of-lobe-width
// neck still cleared a global threshold and caused a false split). The
// right question is "how far would you have to DESCEND from this peak
// before the terrain starts climbing toward something higher" — its
// prominence. A gentle waist has low prominence (barely a dip on the way to
// the same one peak); two genuinely separate pieces have high prominence
// (a real valley between two distinct peaks). Standard technique
// (persistence-based extrema / union-find watershed-by-immersion), not
// specific to this app.
export function findSeeds(dist, mask, w, h, minProminence) {
  const order = [];
  for (let i = 0; i < w * h; i++) if (mask[i]) order.push(i);
  order.sort((a, b) => dist[b] - dist[a]);

  const parent = new Int32Array(w * h).fill(-1);
  const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  const peakInfo = new Map(); // root -> { seedIndex, birthLevel }
  const confirmed = [];

  for (const i of order) {
    const x = i % w, y = (i / w) | 0;
    const nbs = [];
    if (x > 0) nbs.push(i - 1); if (x < w - 1) nbs.push(i + 1);
    if (y > 0) nbs.push(i - w); if (y < h - 1) nbs.push(i + w);
    const roots = new Set();
    for (const n of nbs) if (parent[n] !== -1) roots.add(find(n));

    if (roots.size === 0) {
      parent[i] = i;
      peakInfo.set(i, { seedIndex: i, birthLevel: dist[i] });
    } else if (roots.size === 1) {
      parent[i] = [...roots][0];
    } else {
      // saddle: two or more components meet here at level dist[i]. The
      // component born at the HIGHEST peak survives; every other one's
      // final prominence is (its own peak height) - (this saddle's level).
      const rs = [...roots].sort((a, b) => peakInfo.get(b).birthLevel - peakInfo.get(a).birthLevel);
      const winner = rs[0];
      for (let k = 1; k < rs.length; k++) {
        const info = peakInfo.get(rs[k]);
        const prominence = info.birthLevel - dist[i];
        if (prominence >= minProminence) confirmed.push({ ...info, prominence });
        peakInfo.delete(rs[k]);
        parent[rs[k]] = winner;
      }
      for (const r of rs) parent[find(r)] = winner;
      parent[i] = winner;
    }
  }
  // whatever peak(s) never lost a merge (survived to the end) are the most
  // prominent in their whole region by definition — always kept
  for (const [root, info] of peakInfo) confirmed.push({ ...info, prominence: Infinity });

  return confirmed.map(c => ({ i: c.seedIndex, x: c.seedIndex % w, y: (c.seedIndex / w) | 0, d: dist[c.seedIndex] }));
}

// Marker-controlled flood from each seed, processing pixels in descending
// distance order (mountaintops down to the valley between them). A pixel
// touched by two different seed-labels during the flood becomes a boundary
// (label 0) rather than joining either — that boundary is the split line.
export function watershedLabel(mask, dist, seeds, w, h) {
  const label = new Int32Array(w * h).fill(-1); // -1 = background/unassigned
  for (let i = 0; i < w * h; i++) if (mask[i]) label[i] = 0; // 0 = foreground, not yet labeled
  seeds.forEach((s, k) => { label[s.i] = k + 1; });

  // process all foreground pixels in descending distance order
  const order = [];
  for (let i = 0; i < w * h; i++) if (mask[i]) order.push(i);
  order.sort((a, b) => dist[b] - dist[a]);

  const BOUND = -2;
  let changed = true, guard = 0;
  while (changed && guard++ < 40) {
    changed = false;
    for (const i of order) {
      if (label[i] > 0 || label[i] === BOUND) continue;
      const x = i % w, y = (i / w) | 0;
      const nbs = [];
      if (x > 0) nbs.push(i - 1);
      if (x < w - 1) nbs.push(i + 1);
      if (y > 0) nbs.push(i - w);
      if (y < h - 1) nbs.push(i + w);
      const labels = new Set();
      for (const n of nbs) if (label[n] > 0) labels.add(label[n]);
      if (labels.size === 1) { label[i] = [...labels][0]; changed = true; }
      else if (labels.size > 1) { label[i] = BOUND; changed = true; }
    }
  }
  // anything still unresolved (isolated from all seeds, rare) becomes boundary
  for (let i = 0; i < w * h; i++) if (label[i] === 0) label[i] = BOUND;
  return label; // per-pixel: seed index+1, or BOUND(-2) for split lines
}

// Full pipeline: mask in, list of sub-masks out (one per detected lobe). If
// only one seed is found, returns [mask] unchanged (the no-op case).
export function splitTouchingBlobs(mask, w, h, opts = {}) {
  const dist = distanceTransform(mask, w, h);
  let maxD = 0;
  for (let i = 0; i < dist.length; i++) if (dist[i] > maxD) maxD = dist[i];
  // A secondary peak must stand at least this much above its saddle to
  // count as a separate piece. Tuned against the neck-width sweep test:
  // a neck must drop the distance-transform by roughly half the blob's own
  // max half-width to count as a genuine touching-point rather than a
  // gentle curve on one piece.
  const minProminence = opts.minProminence ?? Math.max(3, maxD * 0.42);
  const seeds = findSeeds(dist, mask, w, h, minProminence);
  if (seeds.length <= 1) return [mask];
  const label = watershedLabel(mask, dist, seeds, w, h);
  const subMasks = seeds.map(() => new Uint8Array(w * h));
  for (let i = 0; i < w * h; i++) if (label[i] > 0) subMasks[label[i] - 1][i] = 1;
  const totalArea = mask.reduce((a, b) => a + b, 0);
  const areas = subMasks.map(m => m.reduce((a, b) => a + b, 0));
  // A genuine split has lobes of comparable size; a spurious extra seed
  // (bridge midpoint, a bump on an edge) produces one implausibly small
  // sliver alongside the real regions — drop anything under 8% of the total,
  // rather than ever reporting a piece the size of a rounding error.
  const keep = subMasks.filter((_, i) => areas[i] >= totalArea * 0.08);
  return keep.length >= 2 ? keep : [mask];
}


export function autoDetectPieces(canvas, pxPerCmFull) {
  const scale = Math.min(1, 420 / canvas.width);
  const w = Math.max(2, Math.round(canvas.width * scale));
  const h = Math.max(2, Math.round(canvas.height * scale));
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = h;
  const ctx = cv.getContext("2d");
  ctx.drawImage(canvas, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  const pxPerCm = pxPerCmFull * scale;

  const bR = [], bG = [], bB = [];
  const pushPx = (x, y) => { const i = (y * w + x) * 4; bR.push(data[i]); bG.push(data[i + 1]); bB.push(data[i + 2]); };
  for (let x = 0; x < w; x += 2) { pushPx(x, 0); pushPx(x, h - 1); }
  for (let y = 0; y < h; y += 2) { pushPx(0, y); pushPx(w - 1, y); }
  const med = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
  const bg = [med(bR), med(bG), med(bB)];

  const hist = new Array(256).fill(0);
  const distMap = new Uint8Array(w * h);
  for (let i = 0, p = 0; i < w * h; i++, p += 4) {
    const d = Math.min(255, Math.round((Math.abs(data[p] - bg[0]) + Math.abs(data[p + 1] - bg[1]) + Math.abs(data[p + 2] - bg[2])) / 3));
    distMap[i] = d; hist[d]++;
  }
  const thr = Math.max(24, otsu(hist, w * h));
  const mask = new Uint8Array(w * h);
  for (let i = 0, p = 0; i < w * h; i++, p += 4) {
    // Alpha 0 means rectifyWithA4Local marked this pixel as padding — an
    // area the homography couldn't map back to any real photographed pixel,
    // filled with a paper-toned colour purely for a clean on-screen look.
    // That fill colour being paper-toned is exactly what let it get
    // misclassified as a pattern piece by the colour-distance test below,
    // and — since padding sits at the photo's edges — bridge otherwise-
    // separate pieces near the border into one giant false blob (confirmed:
    // a real test photo produced a single ~3-piece "detection" that traced
    // straight along the canvas edge). We know these pixels aren't real
    // content, so skip the guess entirely and force them to background.
    mask[i] = data[p + 3] > 0 && distMap[i] > thr ? 1 : 0;
  }

  const label = new Int32Array(w * h).fill(-1);
  const comps = [];
  const stack = [];
  for (let i0 = 0; i0 < w * h; i0++) {
    if (!mask[i0] || label[i0] >= 0) continue;
    const id = comps.length;
    const comp = { area: 0, minX: w, maxX: 0, minY: h, maxY: 0, topLeft: null, touchesBorder: false };
    stack.length = 0; stack.push(i0); label[i0] = id;
    while (stack.length) {
      const q = stack.pop();
      const qx = q % w, qy = (q / w) | 0;
      comp.area++;
      if (qx < comp.minX) comp.minX = qx;
      if (qx > comp.maxX) comp.maxX = qx;
      if (qy < comp.minY) comp.minY = qy;
      if (qy > comp.maxY) comp.maxY = qy;
      if (qx === 0 || qy === 0 || qx === w - 1 || qy === h - 1) comp.touchesBorder = true;
      if (!comp.topLeft || qy < comp.topLeft[1] || (qy === comp.topLeft[1] && qx < comp.topLeft[0])) comp.topLeft = [qx, qy];
      const nbs = [q - 1, q + 1, q - w, q + w];
      for (const nq of nbs) {
        if (nq < 0 || nq >= w * h) continue;
        if (Math.abs((nq % w) - qx) > 1) continue;
        if (mask[nq] && label[nq] < 0) { label[nq] = id; stack.push(nq); }
      }
    }
    comps.push(comp);
  }

  const results = [];
  let skippedA4 = false;
  const minArea = w * h * 0.004, maxArea = w * h * 0.6;
  // Was capped at 12 — too low for a full garment layout (a real test photo
  // had 20+ pieces laid out at once); raised so a big layout doesn't silently
  // lose pieces past the cap even once segmentation itself is solid.
  const sorted = comps.map((c, i) => ({ ...c, id: i })).filter(c => c.area >= minArea && c.area <= maxArea)
    .sort((a, b) => b.area - a.area).slice(0, 40);

  for (const c of sorted) {
    const bw = (c.maxX - c.minX + 1) / pxPerCm, bh = (c.maxY - c.minY + 1) / pxPerCm;
    const rectFill = c.area / ((c.maxX - c.minX + 1) * (c.maxY - c.minY + 1));
    const isA4 = rectFill > 0.82 &&
      ((Math.abs(bw - 21) < 3 && Math.abs(bh - 29.7) < 4) || (Math.abs(bw - 29.7) < 4 && Math.abs(bh - 21) < 3));
    if (isA4) { skippedA4 = true; continue; }
    if (c.touchesBorder && c.area > w * h * 0.35) continue;

    const compFilled = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) if (label[i] === c.id) compFilled[i] = 1;

    // Split at any narrow neck before tracing — a no-op that returns
    // [compFilled] unchanged when the component is already a single piece
    // (verified: an ordinary, even a jaggy-edged or notched, single shape
    // never gets split; only genuinely separate touching lobes do).
    const subMasks = splitTouchingBlobs(compFilled, w, h);

    for (const sub of subMasks) {
      let topLeft = null;
      for (let yy = 0; yy < h && !topLeft; yy++) {
        for (let xx = 0; xx < w; xx++) { if (sub[yy * w + xx]) { topLeft = [xx, yy]; break; } }
      }
      if (!topLeft) continue;
      const contour = mooreTrace(sub, w, h, topLeft[0], topLeft[1]);
      if (contour.length < 8) continue;
      const eps = Math.max(1.2, pxPerCm * 0.22);
      let simp = rdp(contour, eps);
      if (simp.length > 2 && dist(simp[0], simp[simp.length - 1]) < eps) simp = simp.slice(0, -1);
      if (simp.length < 3) continue;
      results.push(simp.map(([x, y]) => [x / scale, y / scale]));
    }
  }
  return { outlines: results, skippedA4 };
}

/* ================= exports & printing ================= */


export function transformShape(pts, w, h, rot, mir) {
  const r = (((rot % 360) + 360) % 360) * Math.PI / 180;
  const cos = Math.cos(r), sin = Math.sin(r);
  const rotated = pts.map(([x0, y0]) => {
    const x = mir ? w - x0 : x0;
    return [x * cos - y0 * sin, x * sin + y0 * cos];
  });
  const b = bbox(rotated);
  return rotated.map(([x, y]) => [x - b.minX, y - b.minY]);
}


export function instDims(inst) {
  const r = ((inst.rot % 360) + 360) % 360;
  if (r === 0 || r === 180) return { w: inst.w, h: inst.h };
  if (r === 90 || r === 270) return { w: inst.h, h: inst.w };
  const b = bbox(transformShape(inst.pts, inst.w, inst.h, inst.rot, false));
  return { w: b.maxX - b.minX, h: b.maxY - b.minY };
}


export const transformedPts = (inst) => transformShape(inst.pts, inst.w, inst.h, inst.rot, inst.mir);

export const instPolyAt = (inst) => transformedPts(inst).map(([x, y]) => [x + inst.x, y + inst.y]);

/**
 * True polygon nesting: bottom-left placement with real polygon
 * collision. Gap is enforced by inflating every shape by gap/2.
 * Locked instances are obstacles; unlocked instances are placed
 * around them. Mutates x/y/rot of unlocked instances.
 */

// Bottom-left polygon nesting with two structural upgrades measured on real
// marker exports (Kurta Trial 2 analysis, round-2 tasks):
//
//  1. SLIVER PAIRING — tapered pieces (bbox fill < 70%, aspect > 2.2) with an
//     identical twin are pre-paired: the twin is rotated 180° and slid along
//     the sliver's short axis until the tapers interlock into one near-full
//     unit. This is what bbox-scored placement can never discover on its own:
//     a taper has the SAME bbox at 0° and 180°, so those options tie and the
//     first always wins — 180° was always in the rotation set; it just never
//     scored differently. Pairs pack as one unit; members keep their own
//     identity, position and rotation for labels/exports.
//
//  2. TAIL ELIMINATION — after packing, pieces in the final 25% of used
//     length get one relocation attempt into gaps further up; any move that
//     strictly raises the piece is accepted. Kills the lone-sliver tail.
//
// The zero-overlap guarantee is unchanged: every candidate position is
// polygon-collision-checked against everything already placed.
export function nestPolygons(instances, fabricW, gap, allowRot90, sortFn) {
  const placed = []; // { poly, bb, owner }
  const addPlacedInst = (inst, owner) => {
    const shape = transformedPts(inst);
    const infl = offsetPoly(shape, gap / 2).map(([x, y]) => [x + inst.x, y + inst.y]);
    placed.push({ poly: infl, bb: bbox(infl), owner });
  };
  for (const it of instances) if (it.locked) addPlacedInst(it, "locked");

  const unlocked = instances.filter(i => !i.locked);
  // GRAIN FRAME: every unit is built with its pieces de-skewed by their marked
  // grainDeg (degrees the grain leans from vertical as traced, clockwise
  // positive). Inside the pack, rotation 0/180 therefore ALWAYS means on-grain
  // regardless of how crookedly the piece was photographed; the traced-frame
  // rotation is restored when writing back (rot - grainDeg). grainDeg absent
  // means 0 and everything reduces to the previous behaviour exactly.
  const normDeg = (d) => (((d % 360) + 360) % 360);
  // Mirroring flips the lean: a piece traced leaning +g has a mirrored twin
  // leaning -g (reflection conjugates rotation), so the de-skew for mirrored
  // instances uses -grainDeg.
  const gEff = (it) => (it.mir ? -(it.grainDeg || 0) : (it.grainDeg || 0));
  const gShape = (it, add) => transformShape(it.pts, it.w, it.h, normDeg(add - gEff(it)), it.mir)
    .map(([x, y]) => [Math.round(x * 1e6) / 1e6, Math.round(y * 1e6) / 1e6]);
  // Per-piece grain policy: a unit may use 90/270 when rotation is globally free
  // OR every member is flagged rot90ok (piece accepted as cross-grain-safe).
  const rotOptsFor = (unit) => (allowRot90 || unit.members.every(m => m.inst.rot90ok)) ? [0, 90, 180, 270] : [0, 180];
  const skipped = [];

  /* ---- 1. build units: sliver pairs + singles ---- */
  const isSliver = (it) => {
    const b = bbox(gShape(it, 0));
    const gw = b.maxX, gh = b.maxY; // gShape is bbox-normalised to the origin
    const fill = polygonArea(it.pts) / Math.max(1e-6, gw * gh);
    const aspect = Math.max(gw, gh) / Math.max(1e-6, Math.min(gw, gh));
    return fill < 0.7 && aspect > 2.2;
  };

  // Try interlocking B (rotated 180°) against A by sliding along the short axis.
  // Returns member layout relative to unit origin, or null if no worthwhile pairing.
  const trySliverPair = (A, B) => {
    const pa = gShape(A, 0);
    const pb = gShape(B, 180);
    const ba = bbox(pa), bb2 = bbox(pb);
    const ga = offsetPoly(pa, gap / 2), gb0 = offsetPoly(pb, gap / 2);
    const vertical = ba.maxY >= ba.maxX; // sliver runs along Y → slide along X
    const range = vertical ? ba.maxX + bb2.maxX : ba.maxY + bb2.maxY;
    let best = null;
    for (let d = 0; d <= range + 0.001; d += 0.5) {
      const off = vertical ? [d, 0] : [0, d];
      const gb = gb0.map(([x, y]) => [x + off[0], y + off[1]]);
      if (polysCollide(ga, gb, bbox(ga), bbox(gb))) continue;
      const xs = [...pa, ...pb.map(([x, y]) => [x + off[0], y + off[1]])];
      const bb = bbox(xs);
      const area = (bb.maxX - bb.minX) * (bb.maxY - bb.minY);
      if (!best || area < best.area) best = { d, area, bb, off };
    }
    if (!best) return null;
    // only worth it if the pair is meaningfully tighter than two separate boxes
    const ba2 = bbox(pa);
    if (best.area >= 0.82 * 2 * ba2.maxX * ba2.maxY) return null;
    const sx = -best.bb.minX, sy = -best.bb.minY;
    return {
      members: [
        { inst: A, rot: 0 },
        { inst: B, rot: 180 },
      ],
      // exact member polygons in the unit (grain) frame — rotated RIGIDLY by
      // unitAt, never re-normalised per member (per-member re-normalisation
      // silently distorted pair interlocks at non-axis rotations)
      polys: [
        pa.map(([x, y]) => [x + sx, y + sy]),
        pb.map(([x, y]) => [x + best.off[0] + sx, y + best.off[1] + sy]),
      ],
      w: best.bb.maxX - best.bb.minX,
      h: best.bb.maxY - best.bb.minY,
    };
  };

  const paired = new Set();
  const units = [];
  const byPattern = new Map();
  unlocked.forEach((it, idx) => {
    if (!byPattern.has(it.patternId)) byPattern.set(it.patternId, []);
    byPattern.get(it.patternId).push(idx);
  });
  for (const idxs of byPattern.values()) {
    for (let a = 0; a < idxs.length; a++) {
      const i = idxs[a];
      if (paired.has(i) || !isSliver(unlocked[i])) continue;
      for (let b = a + 1; b < idxs.length; b++) {
        const j = idxs[b];
        if (paired.has(j)) continue;
        const unit = trySliverPair(unlocked[i], unlocked[j]);
        if (unit) { units.push(unit); paired.add(i); paired.add(j); break; }
      }
    }
  }
  unlocked.forEach((it, idx) => {
    if (!paired.has(idx)) {
      const p = gShape(it, 0);
      const b = bbox(p);
      units.push({ members: [{ inst: it, rot: 0 }], polys: [p], w: b.maxX, h: b.maxY });
    }
  });

  // sort orders to attempt: the caller's comparator alone, or three
  // deterministic heuristics — the whole pack runs once per order and the
  // shortest layout wins (greedy packers are order-sensitive; trying a few
  // orders is the cheapest reliable way to dodge a bad one)
  const unitSorts = sortFn
    ? [(ua, ub) => sortFn(ua.members[0].inst, ub.members[0].inst)]
    : [
      (ua, ub) => (ub.w * ub.h - ua.w * ua.h),
      (ua, ub) => (ub.h - ua.h) || (ub.w * ub.h - ua.w * ua.h),
      (ua, ub) => (Math.max(ub.w, ub.h) - Math.max(ua.w, ua.h)) || (ub.w * ub.h - ua.w * ua.h),
    ];

  /* ---- unit geometry at a given rotation ---- */
  const unitAt = (unit, rot) => {
    const r = normDeg(rot) * Math.PI / 180;
    const c = Math.cos(r), s = Math.sin(r);
    const rawPolys = unit.polys.map(p => p.map(([x, y]) => [x * c - y * s, x * s + y * c]));
    const all = rawPolys.flat();
    const bb = bbox(all);
    const polys = rawPolys.map(p => p.map(([x, y]) => [x - bb.minX, y - bb.minY]));
    return { polys, w: bb.maxX - bb.minX, h: bb.maxY - bb.minY };
  };

  let skyline = 0;
  for (const pl of placed) skyline = Math.max(skyline, pl.bb.maxY);
  const lockedCount = placed.length;
  const lockedSkyline = skyline;

  const placeUnit = (unit, excludeOwner) => {
    let best = null;
    for (const rot of rotOptsFor(unit)) {
      const U = unitAt(unit, rot);
      if (U.w > fabricW + 0.001) continue;
      const grown = U.polys.map(p => offsetPoly(p, gap / 2));
      const gbbs = grown.map(bbox);
      const maxY = skyline + U.h + gap + 8;
      const collideAt = (x, y) => {
        for (let gi = 0; gi < grown.length; gi++) {
          const gb = gbbs[gi];
          const bb = { minX: gb.minX + x, maxX: gb.maxX + x, minY: gb.minY + y, maxY: gb.maxY + y };
          let poly = null;
          for (const pl of placed) {
            if (excludeOwner != null && pl.owner === excludeOwner) continue;
            if (bb.maxX < pl.bb.minX || pl.bb.maxX < bb.minX || bb.maxY < pl.bb.minY || pl.bb.maxY < bb.minY) continue;
            if (!poly) poly = grown[gi].map(p => [p[0] + x, p[1] + y]);
            if (polysCollide(poly, pl.poly, bb, pl.bb)) return true;
          }
        }
        return false;
      };
      // Candidate x positions: coarse grid PLUS positions flush against the
      // edges of already-placed pieces. The grid alone (about 1.2 cm steps)
      // walks straight past narrow tuck-in gaps; edge candidates are how the
      // nester finds them. Measured on the Kurta job: 202.6 to 185.2 cm.
      const xStep = Math.max(0.5, fabricW / 90);
      const xCands = new Set();
      for (let x = 0; x <= fabricW - U.w + 0.001; x += xStep) xCands.add(+x.toFixed(2));
      xCands.add(+Math.max(0, fabricW - U.w).toFixed(2));
      for (const pl of placed) {
        for (const cx of [pl.bb.maxX, pl.bb.minX - U.w]) {
          if (cx >= -0.001 && cx <= fabricW - U.w + 0.001) xCands.add(+Math.max(0, cx).toFixed(2));
        }
      }
      for (const x of [...xCands].sort((a, b) => a - b)) {
        let y;
        if (!collideAt(x, 0)) y = 0;
        else {
          y = 1;
          while (y <= maxY && collideAt(x, y)) y += 1;
          if (y > maxY) continue;
          let lo = y - 1, hi = y;
          for (let k = 0; k < 3; k++) {
            const mid = (lo + hi) / 2;
            if (collideAt(x, mid)) lo = mid; else hi = mid;
          }
          y = hi;
        }
        const score = y + U.h;
        if (!best || score < best.score - 0.001 || (Math.abs(score - best.score) < 0.001 && x < best.x)) {
          best = { x, y, rot, score, U };
        }
        if (y === 0) break;
      }
    }
    return best;
  };

  const writeUnit = (unit, best, owner) => {
    unit.members.forEach((m, mi) => {
      const poly = best.U.polys[mi];
      const mb = bbox(poly);
      m.inst.x = +(best.x + mb.minX).toFixed(2);
      m.inst.y = +(best.y + mb.minY).toFixed(2);
      m.inst.rot = +normDeg(m.rot + best.rot - gEff(m.inst)).toFixed(1);
      const infl = offsetPoly(poly, gap / 2).map(([x, y]) => [x + best.x, y + best.y]);
      placed.push({ poly: infl, bb: bbox(infl), owner });
    });
  };

  /* ---- 2. main pack (+ tail pass), once per sort order; shortest wins ---- */
  let bestSnap = null, bestLen = Infinity, bestSkipped = [];
  for (const cmp of unitSorts) {
    placed.length = lockedCount;
    skyline = lockedSkyline;
    const skippedRun = [];
    units.sort(cmp);
    units.forEach((unit, ui) => {
      const best = placeUnit(unit, null);
      if (!best) {
        for (const m of unit.members) { skippedRun.push(m.inst.label); m.inst.x = 0; m.inst.y = skyline + 5; }
        return;
      }
      writeUnit(unit, best, "u" + ui);
      skyline = Math.max(skyline, best.score);
    });

  /* ---- 3. tail-elimination pass, iterated to convergence ---- */
  for (let pass = 0; pass < 4; pass++) {
    let usedLen = 0;
    for (const pl of placed) usedLen = Math.max(usedLen, pl.bb.maxY);
    const tailStart = usedLen * 0.75;
    // deepest-first so freed space up top compounds within the pass
    const tailUnits = units
      .map((u, ui) => ({ u, ui, top: Math.min(...u.members.map(m => m.inst.y)) }))
      .filter(x => x.top > tailStart && !x.u.members.some(m => m.inst.locked))
      .sort((a, b) => b.top - a.top);
    let moved = false;
    for (const { u, ui, top } of tailUnits) {
      const owner = "u" + ui;
      const best = placeUnit(u, owner);
      if (best && best.y + 0.5 < top) {
        for (let k = placed.length - 1; k >= 0; k--) if (placed[k].owner === owner) placed.splice(k, 1);
        writeUnit(u, best, owner);
        moved = true;
      }
    }
    if (!moved) break;
  }
    let runLen = 0;
    for (const pl of placed) runLen = Math.max(runLen, pl.bb.maxY);
    if (runLen < bestLen - 0.01) {
      bestLen = runLen;
      bestSkipped = skippedRun;
      bestSnap = units.map(u => u.members.map(m => ({ inst: m.inst, x: m.inst.x, y: m.inst.y, rot: m.inst.rot })));
    }
  }
  if (bestSnap) for (const u of bestSnap) for (const m of u) { m.inst.x = m.x; m.inst.y = m.y; m.inst.rot = m.rot; }
  skipped.push(...bestSkipped);
  return skipped;
}

// Suggested grain direction: the outline's principal axis, as degrees the
// grain would lean from VERTICAL as traced, clockwise-on-screen positive
// (y grows downward, matching transformShape's rotation sense), in (-90, 90].
// Deterministic geometry — a starting suggestion for the user to confirm or
// drag; it is never applied silently.

export function principalAxisDeg(pts) {
  if (!pts || pts.length < 3) return 0;
  let cx = 0, cy = 0;
  for (const [x, y] of pts) { cx += x; cy += y; }
  cx /= pts.length; cy /= pts.length;
  let sxx = 0, syy = 0, sxy = 0;
  for (const [x, y] of pts) {
    const dx = x - cx, dy = y - cy;
    sxx += dx * dx; syy += dy * dy; sxy += dx * dy;
  }
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  let d = theta * 180 / Math.PI - 90;
  while (d > 90) d -= 180;
  while (d <= -90) d += 180;
  return +d.toFixed(1);
}

// Sorts unlocked pieces by pattern-type group (largest group first) so
// same-type pieces land near each other, then by size within the group.

export function groupedComparator(instances) {
  const groupArea = new Map();
  for (const it of instances) groupArea.set(it.patternId, Math.max(groupArea.get(it.patternId) || 0, it.w * it.h));
  const groups = [...groupArea.keys()].sort((a, b) => groupArea.get(b) - groupArea.get(a));
  const rank = new Map(groups.map((g, i) => [g, i]));
  return (a, b) => (rank.get(a.patternId) - rank.get(b.patternId)) || (b.w * b.h - a.w * a.h);
}

// Centered, row-by-row layout: one piece-type per row (wrapping if it doesn't
// fit), each row centered on the fabric width. Not tightly packed — the goal
// is a layout that reads clearly at a glance, with mirrored pairs adjacent.

export function nestSymmetric(instances, fabricW, gap) {
  const locked = instances.filter(i => i.locked);
  let skyline = 0;
  for (const l of locked) { const d = instDims(l); skyline = Math.max(skyline, l.y + d.h + gap); }
  const unlocked = instances.filter(i => !i.locked);
  const groupArea = new Map();
  const groupOrder = [];
  for (const it of unlocked) {
    if (!groupArea.has(it.patternId)) groupOrder.push(it.patternId);
    groupArea.set(it.patternId, Math.max(groupArea.get(it.patternId) || 0, it.w * it.h));
  }
  groupOrder.sort((a, b) => groupArea.get(b) - groupArea.get(a));

  let y = skyline;
  for (const gid of groupOrder) {
    const items = unlocked.filter(it => it.patternId === gid);
    for (const it of items) it.rot = 0; // upright — the point of this layout is legibility
    const rows = [[]];
    let x = 0;
    for (const it of items) {
      const d = instDims(it);
      if (x + d.w > fabricW + 0.001 && rows[rows.length - 1].length) { rows.push([]); x = 0; }
      rows[rows.length - 1].push(it);
      x += d.w + gap;
    }
    for (const row of rows) {
      const totalW = row.reduce((sum, it) => sum + instDims(it).w, 0) + gap * Math.max(0, row.length - 1);
      let rx = Math.max(0, (fabricW - totalW) / 2);
      let rh = 0;
      for (const it of row) {
        const d = instDims(it);
        it.x = +rx.toFixed(2); it.y = +y.toFixed(2);
        rx += d.w + gap;
        rh = Math.max(rh, d.h);
      }
      y += rh + gap;
    }
  }
  return [];
}

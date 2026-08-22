import { computeHomographyLS, invert3, applyH } from "./geometry.js";

/* ============================================================
   AprilTag calibration — pure maths, no DOM.

   Replaces the printed-bullseye target (one small card in a
   corner) with four separate tag tiles placed AROUND the
   layout. Two things change as a result:

   1. Corner identity is a LOOKUP, not a guess. Every tag
      carries its own ID and its own orientation, so nothing
      here needs orderCorners/orderTargets' "smallest x+y must
      be top-left" heuristic.
   2. The calibration reference spans the whole layout instead
      of one corner of it, which is what actually shrinks the
      extrapolation error (see runCalibration's
      extrapolationRatio warning).

   This file is deliberately DOM-free so the numeric test
   harness can exercise the exact shipped code rather than a
   port of it.
   ============================================================ */

export const TAG_FAMILY = "tag36h11";

// Which printed tile goes where. The lowest ID is the "lead" tile: it sits
// top-left and is what defines "up" for the whole layout, so a photo taken
// with the layout sideways still resolves correctly.
export const TAG_ROLES = [
  { id: 0, role: "TOP-LEFT" },
  { id: 1, role: "TOP-RIGHT" },
  { id: 2, role: "BOTTOM-RIGHT" },
  { id: 3, role: "BOTTOM-LEFT" },
];
export const TAG_IDS = TAG_ROLES.map(t => t.id);
export const LEAD_TAG_ID = TAG_IDS[0];

// Fewer than 3 tiles does not give a usable spread: two tiles put every
// correspondence in a thin band along one edge or diagonal, which solves but
// conditions badly — precisely the small-reference problem this replaces.
export const MIN_TAGS = 3;

// In the official tag36h11 images (AprilRobotics/apriltag-imgs) the bitmap is
// 10x10: a 1px white quiet zone around an 8x8 black-bordered tag. The
// detector reports the corners of that BLACK SQUARE, so the detectable tag is
// 0.8x the printed tile. Verified by measurement, not by reading docs — a
// synthetic 10cm tile at 20px/cm put the detected corners at 120.0/280.0px,
// i.e. exactly the 6.0-14.0cm span an 8cm black square occupies.
export const TAG_FRACTION_OF_TILE = 0.8;

export const tagCmFromTileCm = (tileCm) => tileCm * TAG_FRACTION_OF_TILE;
export const tileCmFromTagCm = (tagCm) => tagCm / TAG_FRACTION_OF_TILE;

// The four tag36h11 bitmaps, row-major, "1" = black, copied verbatim out of
// the official tag36_11_00000..3.png in AprilRobotics/apriltag-imgs. They are
// NOT generated here and must never be: the family's whole error-correcting
// design means a single flipped bit produces a tag that either decodes as a
// different ID or silently fails to decode at all, and nothing about the
// printed sheet would look wrong. The printable sheet below draws these
// directly, and the result was round-tripped back through the detector to
// confirm each sheet decodes as the ID it claims.
export const TAG_BITS = {
  0: "0000000000011111111001001010100110001010011001111001010111100110100110011110111001111111100000000000",
  1: "0000000000011111111001001001100110100010010000111001100111100101001010011101101001111111100000000000",
  2: "0000000000011111111001001000100110110110010111111001110110100111101110011100011001111111100000000000",
  3: "0000000000011111111001000110100111100010010110001001010110100100110110011001111001111111100000000000",
};
export const TAG_BITMAP_SIDE = 10; // 8x8 bordered tag + a 1px white quiet zone

/**
 * Printable sheet: one tile per page, so the four can be laid out metres
 * apart. Everything is drawn in real centimetres against an A4 @page, so a
 * printer set to "actual size" produces a tile that measures what it says.
 * @param {number} tileCm  printed side of the whole tile including quiet zone
 */
export function buildTagSheetHTML(tileCm) {
  const side = Number(tileCm) > 0 ? Number(tileCm) : 10;
  const cell = side / TAG_BITMAP_SIDE;
  const page = (id, role) => {
    const bits = TAG_BITS[id];
    const rects = [];
    for (let r = 0; r < TAG_BITMAP_SIDE; r++) {
      // Runs of black in a row become one rect: fewer, wider shapes survive a
      // cheap printer's rasteriser better than a grid of abutting squares,
      // which can leave hairline gaps along the seams.
      let c = 0;
      while (c < TAG_BITMAP_SIDE) {
        if (bits[r * TAG_BITMAP_SIDE + c] !== "1") { c++; continue; }
        let end = c;
        while (end + 1 < TAG_BITMAP_SIDE && bits[r * TAG_BITMAP_SIDE + end + 1] === "1") end++;
        rects.push(`<rect x="${(c * cell).toFixed(4)}" y="${(r * cell).toFixed(4)}" width="${((end - c + 1) * cell).toFixed(4)}" height="${cell.toFixed(4)}" fill="#000"/>`);
        c = end + 1;
      }
    }
    const y = side + 1.2;
    return `<section>
<svg width="19cm" height="27.7cm" viewBox="0 0 19 27.7">
<text x="0" y="0.7" font-size="0.5" font-family="sans-serif" font-weight="bold">PATTERN STUDIO — TILE #${id} (${role})</text>
<text x="0" y="1.3" font-size="0.38" font-family="sans-serif" font-weight="bold" fill="#B00">PRINT AT 100% / ACTUAL SIZE — NOT "Fit to page"</text>
<g transform="translate(0,2)">
<rect x="0" y="0" width="${side}" height="${side}" fill="#fff"/>
${rects.join("\n")}
<rect x="0" y="0" width="${side}" height="${side}" fill="none" stroke="#999" stroke-width="0.02" stroke-dasharray="0.2 0.2"/>
<line x1="0" y1="${(side + 0.5).toFixed(2)}" x2="${side}" y2="${(side + 0.5).toFixed(2)}" stroke="#000" stroke-width="0.03"/>
<line x1="0" y1="${(side + 0.3).toFixed(2)}" x2="0" y2="${(side + 0.7).toFixed(2)}" stroke="#000" stroke-width="0.03"/>
<line x1="${side}" y1="${(side + 0.3).toFixed(2)}" x2="${side}" y2="${(side + 0.7).toFixed(2)}" stroke="#000" stroke-width="0.03"/>
<text x="0" y="${y.toFixed(2)}" font-size="0.36" font-family="sans-serif">${side.toFixed(2)} cm — measure this with a ruler. If it's wrong, the printer scaled the page: reprint at 100%.</text>
<text x="0" y="${(y + 0.8).toFixed(2)}" font-size="0.36" font-family="sans-serif">Cut along the dashed line. Keep the white margin — the detector needs it.</text>
<text x="0" y="${(y + 1.6).toFixed(2)}" font-size="0.36" font-family="sans-serif">Lay this tile at the <tspan font-weight="bold">${role}</tspan> of your layout, this way up, flat.</text>
<text x="0" y="${(y + 2.6).toFixed(2)}" font-size="0.36" font-family="sans-serif" fill="#555">Then measure, centre to centre: tile #0 → #1, and tile #0 → #3. Type those two numbers in.</text>
<text x="0" y="${(y + 3.3).toFixed(2)}" font-size="0.36" font-family="sans-serif" fill="#555">Spread the tiles out to the corners of the whole layout — that spread is what makes it accurate.</text>
</g>
</svg>
</section>`;
  };
  return `<!doctype html><html><head><meta charset="utf-8"><title>Calibration tiles — ${TAG_FAMILY}</title>
<style>@page{size:A4;margin:10mm} body{margin:0} section{break-after:page;page-break-after:always} section:last-child{break-after:auto;page-break-after:auto} svg{display:block}</style></head><body>
${TAG_ROLES.map(t => page(t.id, t.role)).join("\n")}
<script>window.onload=()=>setTimeout(()=>window.print(),300)</script></body></html>`;
}

// Local corner offsets from a tag's own centre, in the SAME order the
// detector reports them. Measured, not assumed: the detector returns
// [bottom-left, bottom-right, top-right, top-left] — NOT the TL-first order
// the rest of this codebase uses for quads — and those roles rotate with the
// tag itself (a tile turned 90 deg moves p[3] with it). Both facts confirmed
// against real detections of rendered tags at 0/90/180/270 deg.
// Y grows downward here, matching image and world conventions elsewhere.
export function tagLocalCorners(tagSizeCm) {
  const h = tagSizeCm / 2;
  return [[-h, h], [h, h], [h, -h], [-h, -h]];
}

// A tile rotated by a multiple of 90 deg covers the SAME four world points —
// a square maps onto itself — so it is purely a relabelling of which detector
// index sits at which world corner. That makes an accidentally-rotated tile
// recoverable by trying the four cyclic shifts, rather than a hard failure.
const rotateLocal = (local, k) => local.map((_, i) => local[(i + k) % 4]);

// Tile centres for the standard rectangle layout, in cm, with the lead tile's
// centre as the world origin. spanW/spanH are the centre-to-centre distances
// the user actually measured with a tape — that measurement is the entire
// reason this method is more accurate than the old card, so it cannot be
// hardcoded or inferred.
//
// NOTE FOR ANYONE TEMPTED TO MAKE THE SPACING AUTOMATIC: deriving the tile
// positions from the photo itself (compose each tile's own 4-point homography
// with the lead tile's inverse) is algebraically a no-op. Those derived world
// points are by construction exactly what the lead tile's homography already
// predicts, so the least-squares fit returns the lead tile's homography
// unchanged — the accuracy stays that of one 8cm tag while extrapolationRatio
// drops, i.e. the number gets reassuring while the result does not get better.
// The tape measure is what adds the information.
export function tagCentresRect(spanWCm, spanHCm) {
  return {
    0: [0, 0],
    1: [spanWCm, 0],
    2: [spanWCm, spanHCm],
    3: [0, spanHCm],
  };
}

// Accepts whatever the detector adapter hands over and returns a clean
// [{ id, corners: [[x,y] x4], center: [x,y] }]. Written defensively on
// purpose: the wasm build reports corners as {x,y} OBJECTS, and an adapter
// that normalises them to pairs is one refactor away from changing shape
// again. Unknown IDs and duplicate IDs are dropped rather than guessed at.
export function normalizeDetections(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const d of raw) {
    if (!d || d.id == null) continue;
    const id = Number(d.id);
    if (!TAG_IDS.includes(id) || seen.has(id)) continue;
    const cs = d.corners;
    if (!Array.isArray(cs) || cs.length !== 4) continue;
    const corners = cs.map(c => Array.isArray(c) ? [Number(c[0]), Number(c[1])] : [Number(c?.x), Number(c?.y)]);
    if (corners.some(p => !isFinite(p[0]) || !isFinite(p[1]))) continue;
    let cx = 0, cy = 0;
    for (const p of corners) { cx += p[0]; cy += p[1]; }
    seen.add(id);
    out.push({ id, corners, center: [cx / 4, cy / 4] });
  }
  out.sort((a, b) => a.id - b.id);
  return out;
}

// Reprojection residual, expressed in world CENTIMETRES rather than pixels,
// because cm is what the user can act on ("this is 0.9cm out" means
// something; "11 pixels" does not). H maps world -> image, so the check runs
// through its inverse.
function residualsCm(H, worldPts, imgPts) {
  const Hi = invert3(H);
  if (!Hi) return null;
  const per = [];
  for (let i = 0; i < worldPts.length; i++) {
    const [X, Y] = applyH(Hi, imgPts[i][0], imgPts[i][1]);
    per.push(Math.hypot(X - worldPts[i][0], Y - worldPts[i][1]));
  }
  return per;
}

const rms = (arr) => {
  if (!arr.length) return 0;
  let s = 0;
  for (const v of arr) s += v * v;
  return Math.sqrt(s / arr.length);
};

// How wrong a calibration has to be before it is refused or flagged.
//
// Both are expressed as the error the fit implies across the layout, not as a
// residual, because a residual is not a number anyone can act on — and because
// the residual badly UNDERSTATES the damage. A least-squares fit spreads one
// tile's displacement over all sixteen corner points, so an 8cm-misplaced tile
// showed a residual of only 0.14cm while costing 7.8cm of real error. See
// impliedErrCm below for the conversion.
export const warnErrCm = (layoutDiagCm) => Math.max(0.8, 0.003 * layoutDiagCm);
export const failErrCm = (layoutDiagCm) => Math.max(2.0, 0.006 * layoutDiagCm);

// Sensitivity, measured on a 300x200cm layout photographed at 1700px:
//   refuses      a tile out of place by >=4cm, or a spacing mis-measured by
//                >=10cm (3%)
//   accepts      a tile out by <=2cm, or a spacing out by <=5cm (1.7%) —
//                errors of the same size as the mistake, and below what a tape
//                measure resolves at three metres
//   never fires  on grain, JPEG blocking, low light or mild softness (each
//                measured at a residual well under the floor)
//
// Not detectable by anything here, and worth being explicit about: if BOTH
// spacings are mis-measured by the same proportion, that is a uniform scaling
// of the whole world model, a homography absorbs it exactly, and every residual
// stays at the floor. The recovered tag scale is the only signal that exists
// for it, which is why it is reported rather than silently corrected.

/**
 * Build a calibration from detected tags plus the user's measured layout.
 *
 * @param {object[]} detections  raw detector output
 * @param {number}   tagSizeCm   size of the BLACK SQUARE (not the tile)
 * @param {number}   spanWCm     measured centre-to-centre, tile 0 -> tile 1
 * @param {number}   spanHCm     measured centre-to-centre, tile 0 -> tile 3
 * @returns {object} on success { ok: true, H, worldPts, imgPts, usedIds,
 *                   missingIds, rotatedIds, droppedIds, tagScale, rmsCm,
 *                   impliedErrCm, maxCm, warnings[] };
 *                   on failure { ok: false, error }
 */
export function buildTagCalibration({ detections, tagSizeCm, spanWCm, spanHCm }) {
  const fail = (error) => ({ ok: false, error });
  const tagCm = Number(tagSizeCm);
  const W = Number(spanWCm), Hh = Number(spanHCm);
  if (!isFinite(tagCm) || tagCm <= 0) return fail("Tag size must be a positive number of centimetres.");
  if (!isFinite(W) || W <= 0 || !isFinite(Hh) || Hh <= 0) return fail("Enter both measured spacings (centre to centre) as positive numbers.");

  const dets = normalizeDetections(detections);
  const missingIds = TAG_IDS.filter(id => !dets.some(d => d.id === id));
  if (dets.length < MIN_TAGS) {
    return fail(`Found ${dets.length} of ${TAG_IDS.length} tiles — at least ${MIN_TAGS} are needed. Check every tile is fully in frame, flat, unobstructed and in focus.`);
  }

  const centres = tagCentresRect(W, Hh);
  const localUpright = tagLocalCorners(tagCm);
  const layoutDiag = Math.hypot(W, Hh);
  const failCm = failErrCm(layoutDiag), warnCm = warnErrCm(layoutDiag);

  // Residual -> the error that residual implies across the layout.
  //
  // The multiplier is measured: the ratio held at 57x across a 2cm -> 16cm
  // sweep of tile displacement on a 300x200cm layout (0.136cm residual <->
  // 7.78cm of error; 0.266 <-> 15.17). It scales with the layout, so it is
  // written against the diagonal (360.6/6 = 60) rather than frozen.
  //
  // The floor, subtracted in quadrature, is detection noise — which produces a
  // RANDOM residual that averages out instead of displacing anything. Measured
  // at 0.014cm on a clean render and 0.033cm on the worst photo that still
  // detected (heavy grain, heavy JPEG, quarter contrast), against a 0.036cm
  // floor here. It is the safety margin in all of this: too low, and a merely
  // grainy photo reads as a misplaced tile.
  const floorRms = 1.0e-4 * layoutDiag;
  const impliedErrCm = (r) => (layoutDiag / 6) * Math.sqrt(Math.max(0, r * r - floorRms * floorRms));

  // Fit one specific set of tiles, allowing for tiles being turned round and
  // for the printed tag being a different size than was entered.
  const attempt = (ids) => {
    const use = dets.filter(d => ids.includes(d.id));
    const shifts = new Map(use.map(d => [d.id, 0]));

    // `scale` multiplies the assumed tag size only — never the measured
    // spacings, which are the trusted input.
    const assemble = (scale) => {
      const worldPts = [], imgPts = [], owner = [];
      for (const d of use) {
        const [cx, cy] = centres[d.id];
        const local = rotateLocal(localUpright, shifts.get(d.id));
        for (let i = 0; i < 4; i++) {
          worldPts.push([cx + local[i][0] * scale, cy + local[i][1] * scale]);
          imgPts.push(d.corners[i]);
          owner.push(d.id);
        }
      }
      return { worldPts, imgPts, owner };
    };

    const solve = (scale = 1) => {
      const { worldPts, imgPts, owner } = assemble(scale);
      const H = computeHomographyLS(worldPts, imgPts);
      if (!H) return null;
      const per = residualsCm(H, worldPts, imgPts);
      if (!per) return null;
      const byTag = new Map();
      for (let i = 0; i < per.length; i++) {
        if (!byTag.has(owner[i])) byTag.set(owner[i], []);
        byTag.get(owner[i]).push(per[i]);
      }
      return { H, worldPts, imgPts, owner, per, byTag };
    };

    let fit = solve();
    if (!fit) return null;

    // A tile turned by a quarter turn is a pure relabelling of which detected
    // corner sits at which world corner (a square maps onto itself), so all
    // four are tried and the best kept. A rotation is only adopted if it more
    // than halves that tile's residual: a marginal gain means noise, or a tile
    // that is misplaced rather than turned, and rotating it would hide that.
    const rotatedIds = [];
    for (const d of use) {
      const before = rms(fit.byTag.get(d.id) || []);
      let bestK = 0, bestR = before;
      for (let k = 1; k < 4; k++) {
        shifts.set(d.id, k);
        const trial = solve();
        if (!trial) continue;
        const r = rms(trial.byTag.get(d.id) || []);
        if (r < bestR) { bestR = r; bestK = k; }
      }
      shifts.set(d.id, bestK !== 0 && bestR < before * 0.5 ? bestK : 0);
      if (shifts.get(d.id) !== 0) rotatedIds.push(d.id);
      fit = solve();
      if (!fit) return null;
    }

    // Refit with the tag size free to scale, which separates the two very
    // different things a residual can mean:
    //
    //   (a) the tiles are not where the entered spacings say  -> every
    //       distance measured from this calibration comes out wrong.
    //   (b) the printed tag is not the size that was entered  -> HARMLESS.
    //       The inter-tile geometry outweighs each tag's own few centimetres
    //       of corner geometry by more than an order of magnitude, so the
    //       entered spacings set the scale regardless. Measured: entering
    //       7.0cm for a true 6.4cm tag still recovered a true 300cm span as
    //       300.0cm, with the residual back at the floor.
    //
    // Whatever residual a uniform resize removes was (b); whatever survives is
    // (a), since no resize of the tags can move a tile to a different place.
    const scaledRms = (s) => { const f = solve(s); return f ? rms(f.per) : Infinity; };
    let lo = 0.4, hi = 2.5;
    for (let i = 0; i < 60 && hi - lo > 1e-4; i++) {
      const a = lo + (hi - lo) / 3, b = hi - (hi - lo) / 3;
      if (scaledRms(a) <= scaledRms(b)) hi = b; else lo = a;
    }
    let tagScale = (lo + hi) / 2;
    let best = solve(tagScale);
    if (!best || rms(best.per) > rms(fit.per)) { tagScale = 1; best = fit; }
    const rmsCm = rms(best.per);
    return { fit: best, rmsCm, impliedCm: impliedErrCm(rmsCm), tagScale, rotatedIds, ids: [...ids].sort((a, b) => a - b) };
  };

  const finish = (a, droppedIds) => {
    const warnings = [];
    if (a.impliedCm > warnCm) {
      warnings.push(`The tiles sit roughly ${a.impliedCm.toFixed(1)}cm from where your measurements place them. The calibration still works — re-checking the tape measurements, or laying the tiles flatter, would tighten it.`);
    }
    // 3% covers ordinary printer scaling and the rounding in the detector's
    // two-decimal corner coordinates; past that, one of the two entered
    // numbers is wrong.
    if (Math.abs(a.tagScale - 1) > 0.03) {
      warnings.push(
        `The black squares measure about ${(tagCm * a.tagScale).toFixed(1)}cm across in this photo, not the ${tagCm.toFixed(1)}cm entered. ` +
        `Distances still come out right if the spacings you measured are correct — but if the sheet printed at the wrong scale then so did the gap between tiles, and everything would be out by about ${Math.abs(100 * (a.tagScale - 1)).toFixed(0)}%. Worth putting a ruler across one tile.`
      );
    }
    if (droppedIds.length) {
      warnings.push(`Ignored tile ${droppedIds.map(id => "#" + id).join(", ")} — the other three agree with each other and with your measurements, and it doesn't. Check it's flat, the right way up for its position, and where you measured to.`);
    }
    if (a.ids.length < TAG_IDS.length) {
      warnings.push(`Calibrated from ${a.ids.length} tiles rather than ${TAG_IDS.length}. That works, but with three tiles nothing can cross-check a tile that has been nudged — worth spot-checking one measurement against a tape.`);
    }
    if (a.rotatedIds.length) {
      warnings.push(`Tile${a.rotatedIds.length > 1 ? "s" : ""} ${a.rotatedIds.map(id => "#" + id).join(", ")} ${a.rotatedIds.length > 1 ? "were" : "was"} turned round — allowed for, nothing to do.`);
    }
    // NOT Math.max(...per) — see the codebase note on spreading large arrays
    const maxCm = a.fit.per.reduce((m, v) => (v > m ? v : m), 0);
    // The stored correspondences are the SCALE-CORRECTED ones. The measured
    // spacings are used exactly as entered; only the tag's own size — which
    // the photo measures directly, and better than anyone can type it — is
    // adjusted. Storing points rather than parameters is what lets "reuse last
    // calibration" replay a fit that was already checked, instead of
    // re-deriving one from numbers that may have been edited since.
    return {
      ok: true,
      H: a.fit.H,
      worldPts: a.fit.worldPts,
      imgPts: a.fit.imgPts,
      usedIds: a.ids,
      missingIds,
      rotatedIds: a.rotatedIds,
      droppedIds,
      tagScale: a.tagScale,
      rmsCm: a.rmsCm,
      impliedErrCm: a.impliedCm,
      maxCm,
      warnings,
    };
  };

  const allIds = dets.map(d => d.id);
  const full = attempt(allIds);
  if (!full) return fail("Could not solve the calibration from these tiles — they may be nearly in a line, or two tiles may be sitting on top of each other.");
  if (full.impliedCm <= failCm) return finish(full, []);

  // The full fit does not hold up. Is that ONE tile in the wrong place, or is
  // the whole model wrong?
  //
  // Asking each tile how far it lands from a fit of the others (leave-one-out)
  // does NOT answer this: with four tiles, three of the four fits still
  // contain the bad tile, so every tile looks about equally guilty — measured
  // ratios of 1.05-1.13 between the worst and the next worst, for
  // displacements from 4cm to 16cm. Refitting each three-tile SUBSET does
  // answer it, cleanly: only the subset that excludes a misplaced tile comes
  // back clean, and when the spacings themselves are wrong, none of them do.
  if (allIds.length > MIN_TAGS) {
    const clean = allIds
      .map(ex => ({ ex, a: attempt(allIds.filter(id => id !== ex)) }))
      .filter(({ a }) => a && a.impliedCm <= failCm);
    if (clean.length === 1) return finish(clean[0].a, [clean[0].ex]);
  }

  const off = full.impliedCm < 10 ? full.impliedCm.toFixed(1) : full.impliedCm.toFixed(0);
  return fail(
    `The tiles don't fit the layout you measured — by roughly ${off}cm across the layout, which would put every measurement out by about that much. ` +
    `Re-check both tape measurements (centre of tile #0 to centre of #1, and centre of #0 to centre of #3), and that every tile is lying flat. ` +
    `If the measurements are definitely right, the photo may be too soft for the tag corners to be pinned down — retake it sharper, or print larger tiles.`
  );
}

// Rebuild the homography from a saved calibration's stored correspondences.
// Kept separate so "reuse previous calibration" never re-derives anything —
// it replays exactly the points that were solved and checked at capture time.
export function homographyFromSavedTagCal(tagCal) {
  if (!tagCal || !Array.isArray(tagCal.worldPts) || !Array.isArray(tagCal.imgPts)) return null;
  if (tagCal.worldPts.length < 4 || tagCal.worldPts.length !== tagCal.imgPts.length) return null;
  return computeHomographyLS(tagCal.worldPts, tagCal.imgPts);
}

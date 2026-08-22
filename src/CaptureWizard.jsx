import { useState, useEffect, useRef, useMemo } from "react";
import { C, FONT, MONO, PIECE_TYPES } from "./theme.js";
import { autoDetectPieces, bbox, computeHomography, detectCalibrationTargets, dilateMask, dist, erodeMask, maskToOutline, nearestSegment, pieceMeasures, sampleArc } from "./geometry.js";
import { buildTagCalibration, buildTagSheetHTML, homographyFromSavedTagCal, tagCmFromTileCm, TAG_IDS } from "./tagcal.js";
import { grayscaleFromCanvas, loadAprilTagDetector } from "./apriltag.js";
import { downloadBlob } from "./exports.js";
import { callAI } from "./ai.js";
import { sGet, sSet } from "./storage.js";
import { LenInput, fmtUnit, unitLabel, useUnit } from "./units.jsx";
import { Btn, Chips, Field, Stat, inputStyle } from "./ui.jsx";
import { Stage } from "./Stage.jsx";
import { MiniPiece } from "./dbShared.jsx";

export const GARMENT_SUGGESTIONS = ["Shirt", "Kurta", "T-shirt", "Dress", "Blouse", "Trouser", "Skirt", "Jacket"];

export const NAME_SUGGESTIONS = ["Front", "Back", "Sleeve", "Collar", "Cuff", "Yoke", "Pocket", "Facing", "Waistband"];


export const WIZ_STEPS = ["Photo", "Calibrate", "Trace pieces", "Details", "Verify"];

export const newPiece = (n) => ({ outline: [], grain: [], name: "", piece: "", cutQty: "1", mirror: false, _label: `Piece ${n}` });

// Rough sharpness estimate (Laplacian variance on a small greyscale copy) —
// cheap enough to run on every photo, precise enough to catch an obviously
// soft/blurry shot before the person invests ten minutes tracing it. This is
// a nudge, not a gate: low score never blocks continuing.
function estimateSharpness(canvas) {
  const w = 220, h = Math.round((canvas.height / canvas.width) * 220);
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = h;
  const ctx = cv.getContext("2d");
  ctx.drawImage(canvas, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  const gray = new Float32Array(w * h);
  for (let i = 0, p = 0; i < w * h; i++, p += 4) gray[i] = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
  let sum = 0, sumSq = 0, n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const lap = -4 * gray[i] + gray[i - 1] + gray[i + 1] + gray[i - w] + gray[i + w];
      sum += lap; sumSq += lap * lap; n++;
    }
  }
  const mean = sum / n;
  return sumSq / n - mean * mean; // variance of the Laplacian
}

// Exposure/glare estimate, same cheap small-copy approach as sharpness
// above. p90 brightness (90th-percentile grey value) catches underexposed
// shots — pieces too dim to tell from the background — without being fooled
// by this app's normally-dark backdrop, since it looks at the BRIGHT end of
// the frame (roughly the pieces themselves), not the average. A meaningful
// fraction of pixels fully clipped to (255,255,255) catches a glare/
// reflection hotspot specifically — different from "the paper is light-
// coloured": real paper photos have texture (grid lines, shadow, print), so
// they rarely have a large literally-blown-out patch. Thresholds verified
// against two real capture photos (both landed at 0% clipped and 227-239
// p90, clear of both thresholds below) and synthetic underexposed/glare
// versions of the same photo (each correctly tripped its threshold).
function estimateExposure(canvas) {
  const w = 220, h = Math.round((canvas.height / canvas.width) * 220);
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = h;
  const ctx = cv.getContext("2d");
  ctx.drawImage(canvas, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  const n = w * h;
  const gray = new Float32Array(n);
  let clipped = 0;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    gray[i] = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
    if (d[p] >= 250 && d[p + 1] >= 250 && d[p + 2] >= 250) clipped++;
  }
  const sorted = Float32Array.from(gray).sort();
  return { p90: sorted[Math.floor(n * 0.9)], clippedFraction: clipped / n };
}


// Printable calibration target sheet: 4 bullseyes (dark dot / light ring /
// dark ring, radius ratio 0.5:1.0:1.5 cm — matches detectCalibrationTargets'
// expected pattern exactly) plus a 10.00 cm reference line so a ruler check
// catches a printer that scaled the page instead of printing actual size.
// Rings enlarged from an earlier 0.3:0.6:0.9 design after real-world testing
// showed detection failing — a 0.3cm ring is only a handful of pixels wide
// in a typical phone photo even before any blur, and blur (or the detector's
// own downscale step) can erase it entirely. Wider rings are strictly more
// tolerant of blur, print quality, and downscaling; the trade-off is a
// slightly smaller reference span between targets, which matters far less
// than detection actually succeeding.
function buildCalibrationTargetHTML() {
  const bullseye = (cx, cy) => `
    <circle cx="${cx}" cy="${cy}" r="1.5" fill="#000"/>
    <circle cx="${cx}" cy="${cy}" r="1.0" fill="#fff"/>
    <circle cx="${cx}" cy="${cy}" r="0.5" fill="#000"/>`;
  const targets = [[2.2, 2.2], [16.8, 2.2], [16.8, 25.5], [2.2, 25.5]].map(([x, y]) => bullseye(x, y)).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>Calibration target — A4</title>
<style>@page{size:A4;margin:10mm} body{margin:0} svg{display:block}</style></head><body>
<svg width="19cm" height="27.7cm" viewBox="0 0 19 27.7">
<text x="0" y="5.0" font-size="0.5" font-family="sans-serif" font-weight="bold">PATTERN STUDIO — CALIBRATION TARGET</text>
<text x="0" y="5.6" font-size="0.38" font-family="sans-serif" font-weight="bold" fill="#B00">PRINT AT 100% / ACTUAL SIZE — NOT "Fit to page"</text>
${targets}
<line x1="1.5" y1="14" x2="11.5" y2="14" stroke="#000" stroke-width="0.04"/>
<line x1="1.5" y1="13.7" x2="1.5" y2="14.3" stroke="#000" stroke-width="0.04"/>
<line x1="11.5" y1="13.7" x2="11.5" y2="14.3" stroke="#000" stroke-width="0.04"/>
<text x="1.5" y="15" font-size="0.4" font-family="sans-serif">10.00 cm — check this with a ruler after printing. If it's off, your printer scaled the page — reprint at 100%.</text>
<text x="1.5" y="20" font-size="0.35" font-family="sans-serif" fill="#555">Place flat in frame with the garment, all 4 marks visible and unobstructed. Photograph from as close to directly overhead as you can.</text>
</svg>
<script>window.onload=()=>setTimeout(()=>window.print(),300)</script></body></html>`;
}

export function CaptureWizard({ onSaved, onSavedContinue, onCancel, existingIndex, existingSets, onDirty }) {
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [busyMsg, setBusyMsg] = useState("");
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");

  const [rawCanvas, setRawCanvas] = useState(null);
  const [rawUrl, setRawUrl] = useState(null);
  // report unsaved capture work upward; cleared on save or approved exit
  useEffect(() => { onDirty && onDirty(rawUrl ? "capture work" : null); }, [rawUrl]);
  useEffect(() => () => { onDirty && onDirty(null); }, []);

  const [calMethod, setCalMethod] = useState(null);
  const [calPts, setCalPts] = useState([]);
  const [knownCm, setKnownCm] = useState("");
  const [dragIdx, setDragIdx] = useState(null);
  const [lastCal, setLastCal] = useState(null);
  const [calPreview, setCalPreview] = useState(null); // { canvas, pxPerCm } — rectified result awaiting a look before Trace opens on top of it
  // Real size of whatever gets manually tapped in the "a4" flow. Defaults to
  // true A4 since that's the common case, but this can't stay hardcoded —
  // "tap a sheet's 4 corners" only gives correct scale/perspective if the
  // sheet really is 21×29.7cm. Anyone tapping an older/different reference
  // sheet (e.g. a calibration page from before the current design, or any
  // other printed sheet) needs to say so, or the math is confidently wrong
  // in exactly the way A4_TARGET_PTS existing at all was meant to prevent.
  const [sheetWCm, setSheetWCm] = useState(21);
  const [sheetHCm, setSheetHCm] = useState(29.7);

  // AprilTag tiles. Every one of these is user-entered because every one of
  // them is a physical measurement of THEIR printed sheet and THEIR table —
  // the hardcoded-dimension assumption is what caused a confirmed calibration
  // bug in this project before. Tile size is what the sheet prints at; the two
  // spans are tape measurements between tile centres, and they are what makes
  // this method more accurate than a small corner card, so there is nothing to
  // infer them from.
  const [tagTileCm, setTagTileCm] = useState(10);
  const [tagSpanW, setTagSpanW] = useState("");
  const [tagSpanH, setTagSpanH] = useState("");
  const [tagFit, setTagFit] = useState(null); // last buildTagCalibration result, for the on-screen report
  // Seeded from the last tag calibration rather than from capture-settings:
  // these three numbers describe the same physical setup the saved calibration
  // was taken from, and last-calibration is the only stored key this feature
  // is allowed to touch.
  useEffect(() => {
    if (lastCal?.worldMethod !== "tags" || !lastCal.tagCal) return;
    const t = lastCal.tagCal;
    if (t.tileCm > 0) setTagTileCm(t.tileCm);
    if (t.spanWCm > 0) setTagSpanW(t.spanWCm);
    if (t.spanHCm > 0) setTagSpanH(t.spanHCm);
  }, [lastCal]);

  const [work, setWork] = useState(null);
  const workCanvasRef = useRef(null);

  const [pieces, setPieces] = useState([newPiece(1)]);
  const [active, setActive] = useState(0);
  const [traceMode, setTraceMode] = useState("outline");
  const [tDrag, setTDrag] = useState(null);
  const [selPt, setSelPt] = useState(null); // { which: 'outline'|'grain', idx } — tapped-and-not-dragged point, ready to delete
  const dragMovedRef = useRef(false);
  const [checkMode, setCheckMode] = useState(false); // "Quick check" — verify scale BEFORE investing time tracing
  const [checkPts, setCheckPts] = useState([]);
  const [fitAll, setFitAll] = useState(true);
  const [tipsOpen, setTipsOpen] = useState(true);
  const bendRef = useRef(null);
  const [histTick, setHistTick] = useState(0);
  const histRef = useRef({}); // per-piece action history for whole-step Undo
  const pushHist = () => {
    const h = histRef.current[active] || (histRef.current[active] = []);
    h.push({ outline: ap.outline.map(p => [...p]), grain: ap.grain.map(p => [...p]) });
    if (h.length > 40) h.shift();
    setHistTick(t => t + 1);
  };
  const undoTrace = () => {
    const h = histRef.current[active];
    if (!h || !h.length) return;
    const prev = h.pop();
    setPieces(ps => ps.map((p, i) => i === active ? { ...p, outline: prev.outline, grain: prev.grain } : p));
    setSelPt(null);
    setHistTick(t => t + 1);
  };
  const canUndo = histTick >= 0 && (histRef.current[active] || []).length > 0;

  const [shared, setShared] = useState({ garment: "", size: "", set: "", prefix: "PAT", seamCm: "1", notes: "" });
  const [verifyVals, setVerifyVals] = useState({});

  const fileRef = useRef(null);
  const galleryRef = useRef(null);

  const [aiProvider, setAiProvider] = useState("claude");
  const [groups, setGroups] = useState([]); // garment groups: {id, code, name}
  const [dbGarments, setDbGarments] = useState([]); // Database rows, for source-linking
  const [garmentQ, setGarmentQ] = useState("");     // filter text for the garment picker
  const { unit } = useUnit();
  useEffect(() => { (async () => {
    setLastCal(await sGet("last-calibration"));
    const ai = await sGet("ai-settings");
    if (ai?.provider) setAiProvider(ai.provider);
    setGroups((await sGet("garment-groups")) || []);
    setDbGarments((await sGet("db-entries")) || []);
    const cs = await sGet("capture-settings");
    if (cs?.tipsSeen) setTipsOpen(false);
    if (cs?.lastPrefix || cs?.lastSeamCm) setShared(sh => ({ ...sh, prefix: cs.lastPrefix || sh.prefix, seamCm: cs.lastSeamCm || sh.seamCm }));
  })(); }, []);
  const dismissTips = async () => {
    setTipsOpen(false);
    try { const cs = (await sGet("capture-settings")) || {}; await sSet("capture-settings", { ...cs, tipsSeen: true }); } catch { }
  };

  // Turns free text into a numbered, reusable garment group (e.g. "GRP-004 — Kurta Full Sleeve").
  // Typing the same name again reuses its existing code instead of minting a new one.
  const assignGroupCode = async () => {
    const raw = shared.set.trim();
    if (!raw || /^GRP-\d+ — /.test(raw)) return;
    const existing = groups.find(g => g.name.toLowerCase() === raw.toLowerCase());
    if (existing) { setShared(sh => ({ ...sh, set: `${existing.code} — ${existing.name}` })); return; }
    let maxN = 0;
    for (const g of groups) { const m = g.code.match(/GRP-(\d+)/); if (m) maxN = Math.max(maxN, parseInt(m[1])); }
    const code = "GRP-" + String(maxN + 1).padStart(3, "0");
    const entry = { id: "g" + Date.now().toString(36), code, name: raw };
    const next = [entry, ...groups];
    try { await sSet("garment-groups", next); setGroups(next); } catch { }
    setShared(sh => ({ ...sh, set: `${code} — ${raw}` }));
  };

  const handleFile = async (f) => {
    if (!f) return;
    setBusy(true); setErr("");
    try {
      const url = URL.createObjectURL(f);
      const img = new Image();
      await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error("Could not read image")); img.src = url; });
      const scale = Math.min(1, 1700 / Math.max(img.width, img.height));
      const cv = document.createElement("canvas");
      cv.width = Math.round(img.width * scale); cv.height = Math.round(img.height * scale);
      cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(url);
      setRawCanvas(cv);
      setRawUrl(cv.toDataURL("image/jpeg", 0.85));
      try {
        const parts = [];
        if (estimateSharpness(cv) < 120) parts.push("a little soft");
        const { p90, clippedFraction } = estimateExposure(cv);
        if (p90 < 90) parts.push("underexposed");
        if (clippedFraction > 0.02) parts.push("washed out by a bright glare or reflection spot");
        if (parts.length) {
          const listed = parts.length === 1 ? parts[0] : parts.length === 2 ? parts.join(" and ") : parts.slice(0, -1).join(", ") + ", and " + parts[parts.length - 1];
          setNote(`This photo looks ${listed} — you can continue, but a retake with better light, focus, or angle may trace more accurately.`);
        }
      } catch { }
      setStep(1);
    } catch (e) { setErr(e.message); }
    setBusy(false);
  };

  // A save is only reusable if this build can actually interpret it. Tag saves
  // carry stored correspondences; every older method carries four tapped
  // points. A save with neither is from a shape this build doesn't know, and
  // offering to "reuse" it would produce a confidently wrong measurement.
  const calIsReadable = (c) => c && (c.worldMethod === "tags"
    ? Array.isArray(c.tagCal?.worldPts) && Array.isArray(c.tagCal?.imgPts)
    : Array.isArray(c.a4Pts) && c.a4Pts.length === 4);
  const canReuse = calIsReadable(lastCal) && rawCanvas && lastCal.srcW === rawCanvas.width && lastCal.srcH === rawCanvas.height;
  const needPts = (calMethod === "a4" || calMethod === "target") ? 4 : calMethod === "distance" ? 2 : 0;

  const calDown = (e, pt, z = 1) => {
    const r = z * rawCanvas.width / 22;
    const hit = calPts.findIndex(p => dist(p, pt) < r);
    if (hit >= 0) { setDragIdx(hit); return; }
    if (calPts.length < needPts) { setCalPts([...calPts, pt]); setDragIdx(calPts.length); }
  };
  const calMove = (e, pt) => { if (dragIdx != null) setCalPts(ps => ps.map((p, i) => i === dragIdx ? pt : p)); };
  const calUp = () => setDragIdx(null);

  // Two different "what do these 4 points mean" world templates, both in
  // real cm on the physical page. Manual tap of a plain sheet gives you the
  // literal page corners — sheetWCm/sheetHCm (user-editable, defaults to
  // true A4) rather than a hardcoded 21×29.7, since "tap a sheet's corners"
  // is only correct if the sheet really is that size; an older or different
  // printed reference sheet needs its real dimensions, not an assumption.
  // The CURRENT printed target sheet's bullseyes are a separate, fixed case:
  // they're NOT at the page corners — buildCalibrationTargetHTML's SVG
  // viewBox is inset 1cm from the physical edge (the 10mm @page margin) and
  // the bullseyes sit a further 2.2cm in from THAT, landing at
  // 1.0+2.2=3.2cm / 1.0+16.8=17.8cm / 1.0+25.5=26.5cm from the true page
  // corners — known and fixed because that print template is fixed, unlike
  // an arbitrary manually-tapped sheet.
  const a4PagePts = () => {
    const w = Number(sheetWCm) || 21, h = Number(sheetHCm) || 29.7;
    return [[0, 0], [w, 0], [w, h], [0, h]];
  };
  const A4_TARGET_PTS = [[3.2, 3.2], [17.8, 3.2], [17.8, 26.5], [3.2, 26.5]];

  // HOverride is for calibrations whose world->image map does not come from
  // four tapped corners: the tag path solves a least-squares homography over
  // 16 detected corners and hands it in ready-made. Everything downstream —
  // the visible-region search, the resolution cap, the resampling loop — is
  // identical, which is the point of passing H rather than forking the
  // pipeline.
  const rectifyWithA4Local = async (srcCanvas, a4Pts, worldPts, onProgress, HOverride) => {
    const H = HOverride || computeHomography(worldPts, a4Pts);
    if (!H) return null;
    const sw0 = srcCanvas.width, sh0 = srcCanvas.height;
    // Find the world-cm region visible in the photo by FORWARD-mapping a grid
    // of world points and keeping those that land inside the image. This is
    // robust even when part of the image lies beyond the perspective horizon
    // (back-projecting image corners there produces Infinity).
    // Search far enough to cover the reference itself plus a garment-sized
    // margin. 350cm was right while every reference was a sheet near the world
    // origin; a tag layout's own corners can sit further out than that, and a
    // reference the search never reaches would be silently cropped away.
    let refCx = 0, refCy = 0, refReach = 0;
    for (const [X, Y] of worldPts) { refCx += X / worldPts.length; refCy += Y / worldPts.length; }
    for (const [X, Y] of worldPts) refReach = Math.max(refReach, Math.abs(X), Math.abs(Y));
    const MAXCM = Math.max(350, refReach + 100), STEP = 5;
    // A point known to be in front of the camera, used to pick which side of
    // the horizon counts as visible. The reference's own centroid always is.
    // (For both sheet templates that centroid is 10.5, 14.85 — the value this
    // was written with before there was more than one shape of reference.)
    const refDen = H[6] * refCx + H[7] * refCy + H[8];
    const refSign = refDen > 0 ? 1 : -1;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let X = -MAXCM; X <= MAXCM; X += STEP) {
      for (let Y = -MAXCM; Y <= MAXCM; Y += STEP) {
        const den = H[6] * X + H[7] * Y + H[8];
        if (den * refSign <= 1e-9) continue;
        const sx = (H[0] * X + H[1] * Y + H[2]) / den, sy = (H[3] * X + H[4] * Y + H[5]) / den;
        if (sx >= 0 && sx < sw0 && sy >= 0 && sy < sh0) {
          if (X < minX) minX = X; if (X > maxX) maxX = X;
          if (Y < minY) minY = Y; if (Y > maxY) maxY = Y;
        }
      }
    }
    minX -= STEP; maxX += STEP; minY -= STEP; maxY += STEP;
    // NOTE: this used to also clamp to within 125cm of the sheet centre —
    // removed. That clamp discarded anything the camera actually photographed
    // beyond 1.25m of the sheet, which is well within normal garment size —
    // it was cropping real content, not protecting against anything (the
    // resolution cap a few lines below already handles "don't make an
    // enormous canvas" by reducing px/cm instead of deleting area). The
    // MAXCM search radius (350cm) is the only bound now, matching what was
    // actually scanned.
    // Always include the calibration reference itself, with a small margin —
    // derived from whichever worldPts template is actually in play, not
    // hardcoded to the page-corner size (that was fine when only "a4"
    // existed; wrong margin for "target", which spans a smaller area).
    const refMinX = Math.min(...worldPts.map(p => p[0])), refMaxX = Math.max(...worldPts.map(p => p[0]));
    const refMinY = Math.min(...worldPts.map(p => p[1])), refMaxY = Math.max(...worldPts.map(p => p[1]));
    minX = Math.min(minX, refMinX - 2); maxX = Math.max(maxX, refMaxX + 2);
    minY = Math.min(minY, refMinY - 2); maxY = Math.max(maxY, refMaxY + 2);
    // How far the actual photographed content reaches beyond the
    // calibration reference's own footprint, as a multiple of the
    // reference's diagonal. A homography solved from 4 points is exact AT
    // those points and provably correct in principle everywhere else, but
    // in practice any real photo has small measurement/angle imprecision
    // that gets extrapolated — and amplified — proportionally to distance
    // from the reference. A target the same size as the content extrapolates
    // very little; a small corner-placed target under a wide layout
    // extrapolates a lot. This doesn't change the math, just flags when the
    // result is worth extra scrutiny (verify a measurement or two by hand).
    const refDiag = Math.hypot(refMaxX - refMinX, refMaxY - refMinY);
    const contentDiag = Math.hypot(maxX - minX, maxY - minY);
    const extrapolationRatio = refDiag > 0 ? contentDiag / refDiag : 1;
    const wCm = maxX - minX, hCm = maxY - minY;
    if (!isFinite(wCm) || !isFinite(hCm) || wCm <= 1 || hCm <= 1) return null;
    const s = Math.min(1500 / wCm, 1500 / hCm, 15);
    const W = Math.round(wCm * s), Hh = Math.round(hCm * s);
    if (!isFinite(W) || !isFinite(Hh) || W < 2 || Hh < 2 || W > 4000 || Hh > 4000) return null;
    const srcData = srcCanvas.getContext("2d").getImageData(0, 0, srcCanvas.width, srcCanvas.height);
    const out = document.createElement("canvas");
    out.width = W; out.height = Hh;
    const octx = out.getContext("2d");
    const outData = octx.createImageData(W, Hh);
    const sd = srcData.data, od = outData.data, sw = srcCanvas.width, sh = srcCanvas.height;
    const h0 = H[0], h1 = H[1], h2 = H[2], h3 = H[3], h4 = H[4], h5 = H[5], h6 = H[6], h7 = H[7], h8 = H[8];
    const CHUNK = 80; // rows per slice of main-thread work
    for (let j = 0; j < Hh; j++) {
      const Ycm = minY + (j + 0.5) / s;
      const rowOff = j * W * 4;
      for (let i = 0; i < W; i++) {
        const Xcm = minX + (i + 0.5) / s;
        const den = h6 * Xcm + h7 * Ycm + h8;
        const xi = ((h0 * Xcm + h1 * Ycm + h2) / den + 0.5) | 0;
        const yi = ((h3 * Xcm + h4 * Ycm + h5) / den + 0.5) | 0;
        const oi = rowOff + i * 4;
        if (xi >= 0 && xi < sw && yi >= 0 && yi < sh) {
          const si = (yi * sw + xi) * 4;
          od[oi] = sd[si]; od[oi + 1] = sd[si + 1]; od[oi + 2] = sd[si + 2]; od[oi + 3] = 255;
        } else {
          // Not real photographed content — alpha 0 marks it as such (was
          // 255 with a paper-toned fill, which is exactly what let it get
          // misread as a pattern piece by auto-detect; see autoDetectPieces'
          // alpha check in geometry.js). The colour value is now cosmetic
          // fallback only (finishCal composites this onto a paper-toned
          // background for the on-screen photo / AI image), so keep it, but
          // alpha is now the actual signal.
          od[oi] = 226; od[oi + 1] = 224; od[oi + 2] = 216; od[oi + 3] = 0;
        }
      }
      if (j % CHUNK === CHUNK - 1) {
        if (onProgress) onProgress(Math.round((100 * j) / Hh));
        await new Promise(r => setTimeout(r, 0)); // let the UI breathe
      }
    }
    octx.putImageData(outData, 0, 0);
    return { canvas: out, pxPerCm: s, extrapolationRatio };
  };

  const finishCal = (canvas, pxPerCm) => {
    workCanvasRef.current = canvas;
    const cv2 = document.createElement("canvas");
    cv2.width = canvas.width; cv2.height = canvas.height;
    const c2 = cv2.getContext("2d");
    c2.fillStyle = "#E2E0D8"; c2.fillRect(0, 0, cv2.width, cv2.height);
    c2.drawImage(canvas, 0, 0);
    setWork({ url: cv2.toDataURL("image/jpeg", 0.78), w: canvas.width, h: canvas.height, pxPerCm });
    setStep(2);
  };

  const quadOrderOk = (pts) => {
    // corners must go around the sheet (any consistent direction), not cross
    const signs = pts.map((_, i) => {
      const a = pts[i], b = pts[(i + 1) % 4], c = pts[(i + 2) % 4];
      return Math.sign((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]));
    });
    return signs.every(sg => sg !== 0 && sg === signs[0]);
  };

  // Assigns each tapped point its true TL/TR/BR/BL role from geometry alone —
  // independent of which order they were TAPPED in. Standard document-corner
  // heuristic: top-left has the smallest (x+y), bottom-right the largest;
  // top-right has the largest (x-y), bottom-left the smallest. This is what
  // actually fixes "tapped a valid loop but started from the wrong corner" —
  // previously that silently mapped the whole photo as if the sheet were
  // rotated, which is the most likely cause of severe perspective distortion.
  const orderCorners = (pts) => {
    const bySum = [...pts].sort((a, b) => (a[0] + a[1]) - (b[0] + b[1]));
    const byDiff = [...pts].sort((a, b) => (a[0] - a[1]) - (b[0] - b[1]));
    const tl = bySum[0], br = bySum[3], tr = byDiff[3], bl = byDiff[0];
    return [tl, tr, br, bl];
  };

  // Auto-detect the printed target sheet — reuses the EXACT same rectify+
  // preview pipeline as manual A4 tapping (sets calPts and calMethod, then
  // calls the same runCalibration path) so every downstream step is already
  // proven. Falls back to manual tap-and-complete on anything short of 4
  // confident targets, pre-seeding whatever WAS found rather than discarding
  // it. Uses calMethod "target", NOT "a4" — these points are the printed
  // bullseye centres, not the physical page corners, and need the matching
  // A4_TARGET_PTS world template (see rectifyWithA4Local) or the perspective
  // correction comes out distorted.
  const runTargetDetect = async () => {
    setErr(""); setBusy(true); setBusyMsg("Looking for the printed targets…");
    try {
      await new Promise(r => setTimeout(r, 30));
      const { points, partial } = detectCalibrationTargets(rawCanvas);
      if (points) {
        setCalMethod("target"); setCalPts(points);
        setNote("Found all 4 printed targets automatically.");
        await runCalibration(points);
      } else {
        setCalMethod("target"); setCalPts(partial.slice(0, 3));
        setErr(partial.length
          ? `Found ${partial.length} of 4 targets automatically — tap the sheet's remaining mark${partial.length === 3 ? "" : "s"} to finish (or drag any that look off).`
          : "Couldn't find the printed targets — check all 4 are visible and well-lit, or tap them manually below.");
      }
    } catch (e) {
      setCalMethod("target"); setCalPts([]);
      setErr("Detection failed: " + (e?.message || "unknown error") + " — tap the 4 printed marks manually.");
    } finally { setBusy(false); }
  };

  // AprilTag tiles. Unlike every other method here this one has no tapping
  // step at all: each tag carries its own ID, so which detected quad is the
  // top-left reference is a lookup rather than the "smallest x+y wins" guess
  // orderCorners has to make. A tile can even be photographed turned round and
  // still resolve, because the ID identifies it and the four corner
  // relabellings are tried.
  const runTagCalibration = async () => {
    setErr(""); setNote(""); setTagFit(null);
    const tileCm = Number(tagTileCm), spanWCm = Number(tagSpanW), spanHCm = Number(tagSpanH);
    if (!(tileCm > 0)) { setErr("Enter the printed tile size."); return; }
    if (!(spanWCm > 0) || !(spanHCm > 0)) { setErr("Enter both measured spacings — centre of tile #0 to centre of #1, and centre of #0 to centre of #3."); return; }
    setBusy(true); setBusyMsg("Loading the tag detector…");
    try {
      await new Promise(r => setTimeout(r, 30));
      const detector = await loadAprilTagDetector();
      setBusyMsg("Looking for the tiles…");
      await new Promise(r => setTimeout(r, 30));
      const { gray, w, h } = grayscaleFromCanvas(rawCanvas);
      const dets = detector.detect(gray, w, h);
      const fit = buildTagCalibration({ detections: dets, tagSizeCm: tagCmFromTileCm(tileCm), spanWCm, spanHCm });
      setTagFit(fit);
      if (!fit.ok) { setErr(fit.error); return; }
      setBusyMsg("Correcting perspective… 0%");
      await new Promise(r => setTimeout(r, 30));
      const res = await rectifyWithA4Local(rawCanvas, null, fit.worldPts,
        pct => setBusyMsg(`Correcting perspective… ${pct}%`), fit.H);
      if (!res) { setErr("Perspective correction failed even though the tiles were found — retake the photo from a less extreme angle."); return; }
      // Stored as points, not as parameters: replaying the exact
      // correspondences that were solved and checked here is what makes
      // "reuse" safe. tileCm/spans ride along so the inputs can be re-seeded
      // and so a future reader can tell what the numbers meant.
      const cal = {
        a4Pts: null, worldMethod: "tags",
        tagCal: {
          worldPts: fit.worldPts, imgPts: fit.imgPts, usedIds: fit.usedIds,
          tileCm, spanWCm, spanHCm, tagScale: fit.tagScale, rmsCm: fit.rmsCm,
        },
        srcW: rawCanvas.width, srcH: rawCanvas.height, savedAt: new Date().toISOString(),
      };
      try { await sSet("last-calibration", cal); setLastCal(cal); } catch { }
      setCalPreview({ canvas: res.canvas, pxPerCm: res.pxPerCm, previewUrl: res.canvas.toDataURL("image/jpeg", 0.8) });
      const notes = [...fit.warnings];
      if (res.extrapolationRatio > 2.5) {
        notes.push(`Your pieces span roughly ${res.extrapolationRatio.toFixed(1)}× the area the four tiles cover. Moving the tiles further apart — out to the corners of the layout rather than clustered — is what shrinks that, and it's the single biggest thing you can do for accuracy.`);
      }
      if (notes.length) setNote(notes.join("\n\n"));
    } catch (e) {
      setErr("Tag detection failed: " + (e?.message || "unknown error") + ". You can still calibrate with the printed target sheet or an A4 sheet.");
    } finally { setBusy(false); }
  };

  // Replay a saved tag calibration. This re-solves the stored
  // correspondences and nothing else — no re-detection, no re-derivation from
  // the stored spacings, so what gets applied is exactly the fit that was
  // checked when it was made. If the save can't produce a homography it is
  // REFUSED rather than fudged: a calibration that silently measures wrong is
  // worse than one that asks to be redone.
  const reuseTagCalibration = async () => {
    const H = homographyFromSavedTagCal(lastCal?.tagCal);
    if (!H) {
      setErr("That saved calibration can't be reused — it was saved without the tile positions this needs. Calibrate from the tiles again (the photo is still here).");
      return;
    }
    setBusy(true); setBusyMsg("Correcting perspective… 0%");
    try {
      await new Promise(r => setTimeout(r, 30));
      const res = await rectifyWithA4Local(rawCanvas, null, lastCal.tagCal.worldPts,
        pct => setBusyMsg(`Correcting perspective… ${pct}%`), H);
      if (!res) { setErr("Perspective correction failed — recalibrate from the tiles."); return; }
      setCalPreview({ canvas: res.canvas, pxPerCm: res.pxPerCm, previewUrl: res.canvas.toDataURL("image/jpeg", 0.8) });
    } catch (e) {
      setErr("Perspective correction failed: " + (e?.message || "unknown error") + ". Recalibrate from the tiles.");
    } finally { setBusy(false); }
  };

  const runCalibration = async (ptsOverride) => {
    setErr("");
    if (calMethod === "tags") { await runTagCalibration(); return; }
    if (calMethod === "reuse" && lastCal?.worldMethod === "tags") { await reuseTagCalibration(); return; }
    if (calMethod === "a4" || calMethod === "target" || calMethod === "reuse") {
      const rawPts = ptsOverride || (calMethod === "reuse" ? lastCal.a4Pts : calPts);
      // Which world template applies travels with the points: for a fresh
      // "a4"/"target" run it's whichever is currently selected; for "reuse"
      // it's whatever the SAVED calibration actually was — including, for
      // "a4", the sheet size that was actually in effect at the time (NOT
      // whatever sheetWCm/sheetHCm currently happen to hold, which may have
      // been changed since). Old saves made before this fix existed have no
      // worldMethod/sheet fields — default those to plain A4 (unchanged
      // behaviour for anyone who was already using true A4); anyone reusing
      // an old target- or custom-sheet-based save will need to recalibrate
      // once so it gets tagged correctly.
      // A saved calibration from a method that doesn't store four tapped
      // points has already been routed away above. Anything reaching here
      // without them is a save this build cannot interpret — refuse it rather
      // than guess, since guessing means measuring confidently wrong.
      if (!Array.isArray(rawPts) || rawPts.length !== 4) {
        setErr("That saved calibration was made a different way and can't be reused here — pick a calibration method below.");
        return;
      }
      const effectiveMethod = calMethod === "reuse" ? (lastCal.worldMethod || "a4") : calMethod;
      const worldPts = effectiveMethod === "target" ? A4_TARGET_PTS
        : calMethod === "reuse" ? [[0, 0], [Number(lastCal.sheetW) || 21, 0], [Number(lastCal.sheetW) || 21, Number(lastCal.sheetH) || 29.7], [0, Number(lastCal.sheetH) || 29.7]]
        : a4PagePts();
      if (!quadOrderOk(rawPts)) {
        setErr("Those 4 points cross each other, so they can't be the corners of one sheet — drag one back into place, or Reset and try again.");
        return;
      }
      const pts = orderCorners(rawPts); // true TL/TR/BR/BL, regardless of tap order
      setBusy(true); setBusyMsg("Correcting perspective… 0%");
      try {
        await new Promise(r => setTimeout(r, 30)); // let the busy state paint
        const res = await rectifyWithA4Local(rawCanvas, pts, worldPts, pct => setBusyMsg(`Correcting perspective… ${pct}%`));
        if (!res) { setErr("Calibration failed — the 4 points may be too close together or nearly in a line. Spread them out to the sheet's actual corners."); return; }
        if (calMethod === "a4" || calMethod === "target") {
          const cal = {
            a4Pts: rawPts, worldMethod: calMethod,
            sheetW: calMethod === "a4" ? sheetWCm : undefined, sheetH: calMethod === "a4" ? sheetHCm : undefined,
            srcW: rawCanvas.width, srcH: rawCanvas.height, savedAt: new Date().toISOString(),
          };
          try { await sSet("last-calibration", cal); setLastCal(cal); } catch { }
        }
        setCalPreview({ canvas: res.canvas, pxPerCm: res.pxPerCm, previewUrl: res.canvas.toDataURL("image/jpeg", 0.8) });
        // A homography is exact at the 4 calibration points and correct
        // everywhere else in principle, but any small real-world angle or
        // measurement imprecision gets extrapolated — and amplified —
        // proportionally to distance from those points. A calibration
        // reference much smaller than the photographed spread (e.g. this
        // target sheet's own 14.6×23.3cm footprint under a layout that
        // spans well over a metre) is the single biggest real-world driver
        // of visible perspective distortion, and no amount of code fixing
        // removes it — only shooting more overhead or placing the reference
        // more centrally does. Surface it rather than let it look like an
        // unexplained wonky photo.
        if (res.extrapolationRatio > 2.5) {
          setNote(`Heads up: your pattern pieces span roughly ${res.extrapolationRatio.toFixed(1)}× the calibration reference's own size. The correction is exact right at the reference, but small angle or measurement error gets amplified the farther content sits from it — pieces far from the reference are the least trustworthy here. For better accuracy next time: shoot as close to directly overhead as you can, and place the reference more centrally in the layout rather than off in a corner. Worth spot-checking a piece or two with a tape measure this time.`);
        }
      } catch (e) {
        setErr("Perspective correction failed: " + (e?.message || "unknown error") + ". Try re-tapping the corners, or retake the photo.");
      } finally {
        setBusy(false);
      }
    } else {
      const cm = parseFloat(knownCm);
      if (!cm || cm <= 0) { setErr("Enter the real distance in cm."); return; }
      finishCal(rawCanvas, dist(calPts[0], calPts[1]) / cm);
    }
  };

  const runAutoDetect = () => {
    if (!workCanvasRef.current) { setErr("Auto-detect needs the calibrated photo — recalibrate first."); return; }
    exitSelectMode(); // pieces are about to be replaced/reindexed — any in-progress selection is now stale
    setBusy(true); setBusyMsg("Detecting pieces…"); setNote("");
    setTimeout(() => {
      try {
        const { outlines, skippedA4 } = autoDetectPieces(workCanvasRef.current, work.pxPerCm);
        if (!outlines.length) {
          setNote("No pieces detected — contrast between patterns and table may be too low. Trace manually, or re-shoot on a plainer surface.");
        } else {
          const detected = outlines.map(o => ({ ...newPiece(0), outline: o, _source: "auto" }));
          setPieces(prev => {
            // Only keep pieces NOT from a previous auto-detect run — manual
            // traces and AI-segmented pieces survive a re-run, but running
            // Auto-detect again REPLACES its own previous results rather
            // than piling more on top. Previously this kept EVERY piece
            // with a real outline regardless of where it came from, so
            // pressing Auto-detect twice doubled the piece count instead of
            // redoing the detection — a real bug, not a "detect more"
            // feature; nothing distinguished "already-detected" from
            // "freshly re-detected" pieces.
            const keep = prev.filter(p => p.outline.length >= 3 && p._source !== "auto");
            return [...keep, ...detected].map((p, i) => ({ ...p, _label: `Piece ${i + 1}` }));
          });
          setActive(0);
          histRef.current = {};
          setNote(`Detected ${outlines.length} piece${outlines.length !== 1 ? "s" : ""}${skippedA4 ? " (calibration sheet excluded)" : ""}. Check each tab — drag points to fix edges, remove false detections.`);
        }
      } catch (e) { setErr("Auto-detect error: " + e.message); }
      setBusy(false);
    }, 30);
  };

  // Experimental alternative to Auto-detect: asks Gemini's native
  // segmentation (Gemini 2.5+ can return per-object masks, not just
  // bounding boxes) to both separate AND classify every piece in one call,
  // instead of the classical-CV detect step + the separate AI-label step.
  // REPLACES existing pieces, same as Auto-detect. Untested against this
  // app's actual photos as of writing — the point of shipping it is to find
  // out, not a claim that it already beats the classical pipeline.
  const runGeminiSegment = async () => {
    if (!workCanvasRef.current || !work) { setErr("Gemini segment needs the calibrated photo — recalibrate first."); return; }
    exitSelectMode(); // pieces are about to be fully replaced/reindexed — any in-progress selection is now stale
    setBusy(true); setBusyMsg("Segmenting pieces (Gemini)…"); setNote("");
    try {
      const base64 = work.url.split(",")[1];
      const promptText = `This photo shows individual garment sewing pattern pieces cut from paper, laid flat on a table, plus one small printed calibration reference card near a corner (it has bullseye corner marks and printed text) — do NOT include that card, it is not a pattern piece.

Give the segmentation mask for every individual pattern piece in the photo. Segment EVERY piece separately, even where two pieces are touching or very close together — never merge touching pieces into a single mask, and never split a single piece into more than one mask.

Output ONLY a JSON list, no prose, no markdown, where each entry has exactly these keys:
- "box_2d": [ymin, xmin, ymax, xmax] normalized to 0-1000
- "mask": the segmentation mask rendered as an actual PNG IMAGE, base64-encoded as a full data URL — a string starting with the literal characters "data:image/png;base64," followed by the encoded image bytes, e.g. "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgA...". Do NOT return the mask as segmentation/codebook tokens (like "<seg_12>" or similar) or any other internal representation — only that rendered base64 PNG data URL string is usable here.
- "label": the piece type, copying the spelling and capitalization EXACTLY from this list: ${PIECE_TYPES.join(", ")}`;
      const text = await callAI("gemini", base64, promptText, 32000);
      const arrMatch = text.match(/\[[\s\S]*\]/);
      let parsed;
      try { parsed = JSON.parse(arrMatch ? arrMatch[0] : text.replace(/```json|```/g, "").trim()); }
      catch { throw new Error("Gemini returned unparseable output: " + text.slice(0, 200)); }
      if (!Array.isArray(parsed) || !parsed.length) {
        console.warn("[runGeminiSegment] empty/invalid response:", text);
        setNote("Gemini returned no pieces — see console for the raw response. Try Auto-detect instead.");
        setBusy(false);
        return;
      }

      const norm = s => String(s || "").trim().toLowerCase();
      const newPieces = [];
      let skipped = 0;

      // Gemini's documented box_2d scale is 0-1000, but has been observed
      // to sometimes return plain 0-1 fractional coordinates instead — if
      // every real detection's box collapses to near-zero width/height
      // (which is exactly what happens dividing an already-0-1 value by
      // 1000 again), every item fails silently downstream and the whole
      // response looks like "nothing decoded" even though it parsed fine.
      // Detect which scale actually came back instead of assuming: a real
      // piece spans well more than 1.5 units even on the 0-1000 scale, so a
      // response where NO coordinate exceeds 1.5 is almost certainly 0-1.
      const allCoords = parsed.flatMap(item => Array.isArray(item.box_2d) ? item.box_2d : []);
      const coordSpan = allCoords.length ? Math.max(...allCoords) : 1000;
      const coordScale = coordSpan <= 1.5 ? 1 : 1000;

      for (const item of parsed) {
        try {
          const [ymin, xmin, ymax, xmax] = item.box_2d || [];
          if (![ymin, xmin, ymax, xmax].every(Number.isFinite)) { skipped++; continue; }
          const bx = Math.max(0, Math.round((xmin / coordScale) * work.w));
          const by = Math.max(0, Math.round((ymin / coordScale) * work.h));
          const bx2 = Math.min(work.w, Math.round((xmax / coordScale) * work.w));
          const by2 = Math.min(work.h, Math.round((ymax / coordScale) * work.h));
          const bw = bx2 - bx, bh = by2 - by;
          if (bw < 4 || bh < 4) { skipped++; continue; }
          if (typeof item.mask !== "string" || !item.mask) { skipped++; continue; }
          // Observed in practice: the model can return its own internal
          // codebook-token representation of the mask (a PaliGemma-style
          // "<start_of_mask><seg_NN>..." sequence — 16 discrete indices into
          // a learned VAE codebook) instead of the requested rendered PNG.
          // That's real data, not garbage, but decoding it needs the actual
          // trained VAE decoder, which isn't available here — no point
          // wasting a failed Image() decode attempt on it. Flagged
          // separately from a generic bad-mask skip so this is diagnosable
          // at a glance if it happens again despite the prompt now asking
          // explicitly for a rendered PNG.
          if (item.mask.includes("<seg") || item.mask.includes("<start_of_mask>")) {
            skipped++;
            if (skipped <= 3) console.warn("[runGeminiSegment] item returned token-encoded mask, not a PNG (prompt fix didn't take this time):", item);
            continue;
          }
          // Also observed: mask sometimes comes back as bare base64, without
          // the "data:image/png;base64," prefix an <img> src needs. Add it
          // if it's missing rather than assuming it's always present — a
          // no-op when the prefix IS already there.
          const maskSrc = item.mask.startsWith("data:image") ? item.mask : `data:image/png;base64,${item.mask}`;

          // The API returns the mask sized to fit its own box, not the full
          // photo — decode it, then resize onto a canvas at the box's real
          // pixel size in the "work" canvas.
          const maskImg = await new Promise((res, rej) => {
            const im = new Image();
            im.onload = () => res(im);
            im.onerror = () => rej(new Error("bad mask image"));
            im.src = maskSrc;
          });
          const mcv = document.createElement("canvas");
          mcv.width = bw; mcv.height = bh;
          const mctx = mcv.getContext("2d");
          mctx.drawImage(maskImg, 0, 0, bw, bh);
          const mdata = mctx.getImageData(0, 0, bw, bh).data;

          // Threshold and trace in LOCAL bbox coordinates, then translate
          // the result — NOT in the full "work" canvas. The previous
          // version allocated a work.w×work.h array (up to 4000×4000 = 16M
          // cells) and scanned all of it PER PIECE, purely to find a
          // topLeft pixel that's only ever inside this small box. With
          // ~20-40 pieces that's hundreds of millions of wasted array reads
          // and up to ~16MB × piece-count of allocation on the main
          // thread — enough to freeze the tab, which is almost certainly
          // the actual "stuck on Segmenting pieces" bug (and, since `busy`
          // never got a chance to reset to false while frozen, every other
          // action button stayed disabled too — including Identify pieces,
          // which is a likely explanation for that report as well, not a
          // second unrelated bug). Working bbox-local keeps every array at
          // bw×bh — typically a few hundred cells across, not thousands.
          const localMask = new Uint8Array(bw * bh);
          for (let ly = 0; ly < bh; ly++) {
            for (let lx = 0; lx < bw; lx++) {
              const v = mdata[(ly * bw + lx) * 4]; // greyscale mask — R channel carries the probability
              if (v > 127) localMask[ly * bw + lx] = 1;
            }
          }
          const localOutline = maskToOutline(localMask, bw, bh, work.pxPerCm);
          if (!localOutline) { skipped++; continue; }
          const outline = localOutline.map(([x, y]) => [x + bx, y + by]);

          const matchType = PIECE_TYPES.find(t => norm(t) === norm(item.label));
          newPieces.push({ ...newPiece(0), outline, piece: matchType || "", name: matchType || (item.label || ""), _source: "ai" });
        } catch (e) {
          skipped++;
          // Log the first few actual failures, not just a count — a silent
          // catch-and-count told us EVERY item failed last time but nothing
          // about why, which is why this needed a guess-and-ship fix rather
          // than a targeted one.
          if (skipped <= 3) console.warn("[runGeminiSegment] item failed:", item, e);
        }
        // Yield to the browser between pieces regardless — cheap insurance
        // so the tab stays responsive (and "Segmenting…" can actually
        // repaint) even if a future photo has unusually large boxes.
        await new Promise(r => setTimeout(r, 0));
      }

      if (!newPieces.length) {
        console.warn("[runGeminiSegment] all items failed to decode. coordScale used:", coordScale, "Raw response:", text, "Parsed:", parsed);
        setNote("Gemini responded, but none of its masks could be decoded — open the browser console (F12 → Console) and copy the \"[runGeminiSegment]\" warning so this can actually be diagnosed, not guessed at again.");
        setBusy(false);
        return;
      }

      setPieces(newPieces.map((p, i) => ({ ...p, _label: `Piece ${i + 1}` })));
      setActive(0);
      histRef.current = {};
      setNote(`Gemini segmented and labeled ${newPieces.length} piece${newPieces.length !== 1 ? "s" : ""}${skipped ? ` (${skipped} skipped — bad box or mask)` : ""}. This REPLACED existing pieces — check each outline, this path is new and unverified against your photos.`);
    } catch (e) {
      setNote("Gemini segmentation unavailable: " + (e.message || "network error") + ". Try Auto-detect instead.");
    }
    setBusy(false);
  };

  const runAILabels = async () => {
    const traced = pieces.map((p, i) => ({ i, p })).filter(x => x.p.outline.length >= 3);
    if (!traced.length) return;
    setBusy(true); setBusyMsg("Asking AI to identify pieces…"); setNote("");
    try {
      // Send an ANNOTATED photo, not the raw one. The old version made the AI
      // blindly back-calculate pixel positions from cm coordinates against an
      // unlabeled photo — workable for 2-3 pieces, close to guessing for the
      // 20+ piece real photos this app actually sees. Drawing the piece
      // number directly on each traced outline turns "guess which blob is
      // piece 7 from its coordinates" into "read the number on the piece" —
      // a much easier and more reliable task for a vision model.
      const annCv = document.createElement("canvas");
      annCv.width = work.w; annCv.height = work.h;
      const actx = annCv.getContext("2d");
      // workCanvasRef.current now has real alpha-0 padding regions (see
      // rectifyWithA4Local) — fill a paper-toned background first, same as
      // finishCal does for the on-screen photo, so those regions don't
      // flatten to black when this canvas is exported as JPEG below.
      actx.fillStyle = "#E2E0D8"; actx.fillRect(0, 0, annCv.width, annCv.height);
      actx.drawImage(workCanvasRef.current, 0, 0);
      const lw = Math.max(3, work.w / 300);
      traced.forEach(({ i, p }) => {
        const o = p.outline;
        actx.beginPath();
        o.forEach((pt, k) => { k === 0 ? actx.moveTo(pt[0], pt[1]) : actx.lineTo(pt[0], pt[1]); });
        actx.closePath();
        actx.lineWidth = lw;
        actx.strokeStyle = "#ff00c8";
        actx.stroke();
        const b = bbox(o);
        const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
        const fontSize = Math.max(22, work.w / 40);
        const label = String(i);
        actx.font = `bold ${fontSize}px sans-serif`;
        const r = Math.max(actx.measureText(label).width, fontSize) / 2 + 6;
        actx.fillStyle = "rgba(255,255,255,0.92)";
        actx.beginPath(); actx.arc(cx, cy, r, 0, Math.PI * 2); actx.fill();
        actx.lineWidth = 2; actx.strokeStyle = "#000"; actx.stroke();
        actx.fillStyle = "#000"; actx.textAlign = "center"; actx.textBaseline = "middle";
        actx.fillText(label, cx, cy);
      });
      const base64 = annCv.toDataURL("image/jpeg", 0.85).split(",")[1];
      const desc = traced.map(({ i, p }) => {
        const m = pieceMeasures(p.outline, work.pxPerCm);
        return `${i}: size ${m.w.toFixed(0)}×${m.h.toFixed(0)}cm`;
      }).join("\n");
      const promptText = `This photo shows garment sewing pattern pieces laid flat on a table. Each piece is outlined in magenta with its number in a white circle at its centre — use that number as ground truth for which piece is which. Classify each numbered piece into EXACTLY one of these types, copying the spelling and capitalization exactly as written: ${PIECE_TYPES.join(", ")}. Piece sizes (secondary cross-check only):\n${desc}\nRespond ONLY with a JSON array like [{"i":0,"piece":"Sleeve"}] — no prose, no markdown, no code fences.`;
      const text = await callAI(aiProvider, base64, promptText);
      // Models occasionally add a stray sentence despite instructions not to —
      // pull out the array substring rather than requiring the whole response
      // to be pure JSON.
      const arrMatch = text.match(/\[[\s\S]*\]/);
      let parsed;
      try { parsed = JSON.parse(arrMatch ? arrMatch[0] : text.replace(/```json|```/g, "").trim()); }
      catch { throw new Error("AI returned unparseable output: " + text.slice(0, 200)); }
      // Resolve matches OUTSIDE the setPieces updater — updaters can run
      // twice under React StrictMode, which would silently double-count
      // matchedCount if the counting lived inside the updater itself.
      const norm = s => String(s || "").trim().toLowerCase();
      const resolved = new Map(); // traced index -> matched PIECE_TYPES string
      if (Array.isArray(parsed)) {
        for (const x of parsed) {
          const idx = Number(x.i);
          if (!Number.isFinite(idx) || resolved.has(idx)) continue;
          // Case/whitespace-tolerant match — an LLM matching a 14-item list by
          // meaning rather than exact string is normal, not a real disagreement.
          const matchType = PIECE_TYPES.find(t => norm(t) === norm(x.piece));
          if (matchType) resolved.set(idx, matchType);
        }
      }
      setPieces(ps => ps.map((p, i) => resolved.has(i)
        ? { ...p, piece: resolved.get(i), name: p.name || resolved.get(i) }
        : p));
      const matchedCount = resolved.size;
      setNote(matchedCount
        ? `AI suggested types for ${matchedCount}/${traced.length} piece${traced.length !== 1 ? "s" : ""} — review them in the Details step. Suggestions only; geometry untouched.`
        : "AI responded but none of its labels matched a known piece type or index — see console for the raw response.");
      if (!matchedCount) console.warn("[runAILabels] no matches. Raw AI response:", text, "Parsed:", parsed);
    } catch (e) {
      setNote("AI labeling unavailable: " + (e.message || "network error") + ". Set piece types manually in Details.");
    }
    setBusy(false);
  };

  const hitRadius = work ? work.w / 22 : 20;
  const ap = pieces[active];
  const patchActive = (fn) => setPieces(ps => ps.map((p, i) => i === active ? fn(p) : p));

  const traceDown = (e, pt, z = 1) => {
    if (checkMode) { setCheckPts(ps => ps.length >= 2 ? [pt] : [...ps, pt]); return; }
    const arr = traceMode === "outline" ? ap.outline : ap.grain;
    const R = z * hitRadius;
    const hit = arr.findIndex(p => dist(p, pt) < R); // any point — anchor OR arc sample
    if (hit >= 0) {
      if (arr[hit].length < 3) {
        // anchor point: draggable, same as before; select-for-delete resolves on release if it wasn't actually dragged
        pushHist();
        dragMovedRef.current = false;
        setTDrag({ which: traceMode, idx: hit, startPt: pt });
      } else {
        // arc-sample point: not draggable (moving one alone would kink the curve),
        // but tap-select it directly so it can be deleted like any other point
        setSelPt({ which: traceMode, idx: hit });
      }
      return;
    }
    setSelPt(null);
    if (traceMode === "outline") {
      if (ap.outline.length >= 3) {
        const seg = nearestSegment(ap.outline, pt, R);
        if (seg >= 0) {
          pushHist();
          setSelPt(null);
          // Anchor-aware bend: arc points are flagged, so pressing anywhere on a
          // curve reshapes the WHOLE arc between its two unflagged anchor points.
          const o = ap.outline, n = o.length;
          let aIdx = seg, guard = 0;
          while (o[aIdx].length > 2 && guard++ <= n) aIdx = (aIdx - 1 + n) % n;
          let bIdx = (seg + 1) % n; guard = 0;
          while (o[bIdx].length > 2 && guard++ <= n) bIdx = (bIdx + 1) % n;
          const base = [];
          let idx = bIdx; guard = 0;
          while (guard++ <= n) { base.push([...o[idx]]); if (idx === aIdx) break; idx = (idx + 1) % n; }
          bendRef.current = { base, edgeIdx: base.length - 1, start: pt, active: false };
          return;
        }
      }
      pushHist();
      patchActive(p => ({ ...p, outline: [...p.outline, pt] }));
      setTDrag({ which: "outline", idx: ap.outline.length });
    } else if (ap.grain.length < 2) {
      pushHist();
      patchActive(p => ({ ...p, grain: [...p.grain, pt] }));
      setTDrag({ which: "grain", idx: ap.grain.length });
    }
  };
  const traceMove = (e, pt, z = 1) => {
    if (bendRef.current) {
      const b = bendRef.current;
      if (!b.active && dist(pt, b.start) > z * hitRadius * 0.4) b.active = true;
      if (b.active) {
        const A = b.base[b.edgeIdx], Bp = b.base[(b.edgeIdx + 1) % b.base.length];
        const chord = dist(A, Bp);
        const step = Math.max(work.pxPerCm * 0.75, chord / 12);
        const arc = sampleArc(A, Bp, pt, step).map(q => [q[0], q[1], 1]);
        const newOutline = [...b.base.slice(0, b.edgeIdx + 1), ...arc, ...b.base.slice(b.edgeIdx + 1)];
        patchActive(p => ({ ...p, outline: newOutline }));
      }
      return;
    }
    if (!tDrag) return;
    if (dist(pt, tDrag.startPt) > hitRadius * 0.15) dragMovedRef.current = true;
    patchActive(p => tDrag.which === "outline"
      ? { ...p, outline: p.outline.map((q, i) => i === tDrag.idx ? pt : q) }
      : { ...p, grain: p.grain.map((q, i) => i === tDrag.idx ? pt : q) });
  };
  const traceUp = () => {
    if (bendRef.current) {
      const b = bendRef.current;
      bendRef.current = null;
      if (!b.active) {
        patchActive(p => { const o = [...b.base]; o.splice(b.edgeIdx + 1, 0, b.start); return { ...p, outline: o }; });
        setTDrag({ which: "outline", idx: b.edgeIdx + 1 });
      }
      return;
    }
    if (tDrag && !dragMovedRef.current) setSelPt({ which: tDrag.which, idx: tDrag.idx });
    setTDrag(null);
  };

  // Deletes exactly the tapped point (anchor or arc sample) — the gap this
  // fixes: previously the only recovery from a stray point was Undo (whole
  // action) or Clear (whole piece). One tap selects, one tap removes just it.
  const deleteSelPt = () => {
    if (!selPt) return;
    pushHist();
    patchActive(p => selPt.which === "outline"
      ? { ...p, outline: p.outline.filter((_, i) => i !== selPt.idx) }
      : { ...p, grain: p.grain.filter((_, i) => i !== selPt.idx) });
    setSelPt(null);
  };

  const addPiece = () => { histRef.current = {}; setSelPt(null); setPieces(ps => [...ps, newPiece(ps.length + 1)]); setActive(pieces.length); setTraceMode("outline"); };
  const removePiece = (i) => {
    histRef.current = {}; setSelPt(null);
    if (pieces.length === 1) { setPieces([newPiece(1)]); setActive(0); return; }
    const next = pieces.filter((_, j) => j !== i).map((p, j) => ({ ...p, _label: `Piece ${j + 1}` }));
    setPieces(next); setActive(Math.max(0, Math.min(active, next.length - 1)));
  };

  // Multi-select for bulk delete/merge — the single "Remove ✕" button only
  // ever handled one piece at a time, so clearing out a batch of bad
  // detections meant clicking into each one individually.
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState(() => new Set());
  const toggleSelected = (i) => setSelected(s => { const n = new Set(s); n.has(i) ? n.delete(i) : n.add(i); return n; });
  const exitSelectMode = () => { setSelectMode(false); setSelected(new Set()); };

  const deleteSelected = () => {
    if (!selected.size) return;
    histRef.current = {}; setSelPt(null);
    const next = pieces.filter((_, i) => !selected.has(i));
    const finalPieces = next.length ? next.map((p, j) => ({ ...p, _label: `Piece ${j + 1}` })) : [newPiece(1)];
    setPieces(finalPieces);
    setActive(0);
    exitSelectMode();
  };

  const selectAllAutoDetected = () => setSelected(new Set(pieces.map((p, i) => [p, i]).filter(([p]) => p._source === "auto").map(([, i]) => i)));

  // Merges 2+ selected pieces' outlines into ONE outline covering their
  // union. Rasterizes each outline into a shared pixel mask (using the
  // browser's own canvas fill — battle-tested polygon filling, no reason to
  // hand-roll a scanline algorithm for this), ORs them together, then
  // CLOSES the gap between them (dilate then erode) before re-tracing with
  // maskToOutline.
  //
  // The closing radius is COMPUTED from the actual measured gap between the
  // selected pieces, not a fixed guess. An earlier version used a fixed
  // ~1.5mm radius on the assumption that a wrongly-split piece always has
  // only a hairline gap — wrong in practice (confirmed: simulated a 5-8mm+
  // real-world gap, which is very plausible for a genuine crease/shadow
  // line between fragments, and the fixed radius silently failed to bridge
  // it). Because maskToOutline only traces the FIRST connected blob it
  // finds, an unbridged mask doesn't error — it just quietly returns one of
  // the pieces, discarding the rest. That's the "merge only keeps one
  // piece" bug. For 3+ pieces, the radius only needs to bridge whichever
  // gaps are necessary to connect everyone (a minimum spanning tree over
  // pairwise gaps), not the largest gap between any two arbitrary pieces.
  const mergeSelected = () => {
    const indices = [...selected].filter(i => (pieces[i]?.outline?.length ?? 0) >= 3);
    if (indices.length < 2) { setErr("Select 2 or more traced pieces to merge."); return; }
    if (!work) { setErr("Merge needs a calibrated photo."); return; }
    try {
      const outlines = indices.map(i => pieces[i].outline);
      const gapBetween = (o1, o2) => {
        let min = Infinity;
        for (const p1 of o1) for (const p2 of o2) {
          const dx = p1[0] - p2[0], dy = p1[1] - p2[1];
          const dd = dx * dx + dy * dy;
          if (dd < min) min = dd;
        }
        return Math.sqrt(min);
      };
      // Prim's MST over the selected pieces' pairwise gaps — the closing
      // radius only needs to bridge the largest edge actually needed to
      // connect every piece into one component, not the largest gap
      // between any two (which may not need to touch directly if a third
      // selected piece bridges them).
      const n = outlines.length;
      const inTree = new Array(n).fill(false);
      const minEdge = new Array(n).fill(Infinity);
      minEdge[0] = 0;
      let maxNeededGap = 0;
      for (let step = 0; step < n; step++) {
        let u = -1;
        for (let v = 0; v < n; v++) if (!inTree[v] && (u === -1 || minEdge[v] < minEdge[u])) u = v;
        inTree[u] = true;
        maxNeededGap = Math.max(maxNeededGap, isFinite(minEdge[u]) ? minEdge[u] : 0);
        for (let v = 0; v < n; v++) {
          if (!inTree[v]) {
            const g = gapBetween(outlines[u], outlines[v]);
            if (g < minEdge[v]) minEdge[v] = g;
          }
        }
      }
      // Sanity cap: merge is for bridging a false split (a real crease,
      // shadow, or stray detection boundary), not for splicing together
      // pieces that were never touching. 3cm is generous for that case and
      // clearly wrong for "these are just two separate pieces."
      if (maxNeededGap > work.pxPerCm * 3) {
        setErr(`Merge failed — the largest gap between selected pieces is about ${(maxNeededGap / work.pxPerCm).toFixed(1)}cm. That's too far apart to be a false split — merge is for pieces auto-detect wrongly cut in two, not for combining separate pieces.`);
        return;
      }
      // +30% over the theoretical minimum (gap/2) plus a small flat buffer —
      // the dilate/erode chamfer-distance approximation needs some headroom
      // to reliably close a gap of exactly the "theoretical" radius
      // (verified numerically: the bare minimum radius left pieces still
      // disconnected in testing; +30% closed every tested case).
      const closeR = Math.max(1, Math.round((maxNeededGap / 2) * 1.3 + work.pxPerCm * 0.15));

      const allPts = outlines.flat();
      const b = bbox(allPts);
      const pad = Math.max(8, closeR + work.pxPerCm * 0.3);
      const ox = Math.floor(b.minX - pad), oy = Math.floor(b.minY - pad);
      const w = Math.ceil(b.maxX - b.minX + pad * 2), h = Math.ceil(b.maxY - b.minY + pad * 2);
      if (w < 2 || h < 2 || w * h > 20_000_000) { setErr("Merge failed — selected pieces are too far apart or too large."); return; }

      const cv = document.createElement("canvas");
      cv.width = w; cv.height = h;
      const ctx = cv.getContext("2d");
      ctx.fillStyle = "#fff";
      indices.forEach(i => {
        const o = pieces[i].outline;
        ctx.beginPath();
        o.forEach((pt, k) => { const x = pt[0] - ox, y = pt[1] - oy; k === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); });
        ctx.closePath();
        ctx.fill();
      });
      const d = ctx.getImageData(0, 0, w, h).data;
      let mask = new Uint8Array(w * h);
      for (let i = 0, p = 0; i < w * h; i++, p += 4) mask[i] = d[p + 3] > 0 ? 1 : 0;

      mask = dilateMask(mask, w, h, closeR);
      mask = erodeMask(mask, w, h, closeR);

      const localOutline = maskToOutline(mask, w, h, work.pxPerCm);
      if (!localOutline) { setErr("Merge failed — the selected pieces don't form one clean combined shape. Try tracing the combined outline manually instead."); return; }
      const outline = localOutline.map(([x, y]) => [x + ox, y + oy]);

      histRef.current = {}; setSelPt(null);
      setPieces(ps => {
        const base = ps[indices[0]];
        const merged = { ...base, outline, _source: undefined };
        const rest = ps.filter((_, i) => !indices.includes(i));
        return [merged, ...rest].map((p, i) => ({ ...p, _label: `Piece ${i + 1}` }));
      });
      setActive(0);
      exitSelectMode();
      setNote(`Merged ${indices.length} pieces into one. Check the combined outline — drag points to clean up the seam if needed.`);
    } catch (e) {
      setErr("Merge failed: " + (e?.message || "unknown error"));
    }
  };

  const allMeasures = useMemo(() => pieces.map(p => pieceMeasures(p.outline, work?.pxPerCm)), [pieces, work]);
  const tracedCount = pieces.filter(p => p.outline.length >= 3).length;
  const allTraced = pieces.every(p => p.outline.length >= 3);
  const activeM = allMeasures[active];

  const nextCodeNumber = (prefix) => {
    let maxN = 0;
    for (const p of existingIndex) {
      if (p.code && p.code.startsWith(prefix + "-")) {
        const n = parseInt(p.code.slice(prefix.length + 1));
        if (!isNaN(n) && n > maxN) maxN = n;
      }
    }
    return maxN + 1;
  };

  const resetForNextCapture = () => {
    setStep(0); setRawCanvas(null); setRawUrl(null); setCalMethod(null); setCalPts([]); setKnownCm("");
    setWork(null); workCanvasRef.current = null; setPieces([newPiece(1)]); setActive(0); setTraceMode("outline");
    histRef.current = {}; setSelPt(null); setCheckMode(false); setCheckPts([]);
    setVerifyVals({});
    // deliberately KEEP shared.prefix and shared.seamCm — the two fields that
    // genuinely stay constant across a capture session; everything else
    // (garment, size, set, notes, Database link) is reset since the next
    // piece is presumed to be a different garment until told otherwise
    setShared(sh => ({ garment: "", size: "", set: "", prefix: sh.prefix, seamCm: sh.seamCm, notes: "", dbGarmentId: "" }));
  };

  const save = async (continueCapturing) => {
    setBusy(true); setBusyMsg("Saving…"); setErr("");
    try {
      const stamp = Date.now().toString(36);
      const imageId = "i" + stamp;
      await sSet("img:" + imageId, { url: work.url, w: work.w, h: work.h, pxPerCm: work.pxPerCm });
      const prefix = (shared.prefix || "PAT").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8) || "PAT";
      let num = nextCodeNumber(prefix);
      const newEntries = [];
      for (let i = 0; i < pieces.length; i++) {
        const p = pieces[i], m = allMeasures[i];
        // grain angle from the tapped grain line — degrees the grain leans from
        // vertical as traced, clockwise positive, (-90, 90]. Same convention as
        // PatternDetail and the nester, so all three can never disagree.
        const grainDeg = p.grain.length === 2 ? (() => {
          let d = Math.atan2(p.grain[1][1] - p.grain[0][1], p.grain[1][0] - p.grain[0][0]) * 180 / Math.PI - 90;
          while (d > 90) d -= 180;
          while (d <= -90) d += 180;
          return +d.toFixed(1);
        })() : null;
        const mv = parseFloat(verifyVals[i]);
        const verified = m && !isNaN(mv) && Math.abs(mv - m.w) <= Math.max(0.5, m.w * 0.01);
        const id = "p" + stamp + "-" + i;
        const code = `${prefix}-${String(num++).padStart(3, "0")}`;
        const name = p.name || p.piece || `${shared.garment || "Piece"} ${i + 1}`.trim();
        const record = {
          id, code, name,
          garment: shared.garment, piece: p.piece, size: shared.size, set: shared.set,
          dbGarmentId: shared.dbGarmentId || null,
          cutQty: parseInt(p.cutQty) || 1, mirror: p.mirror,
          seamCm: parseFloat(shared.seamCm) || 0, notes: shared.notes,
          imageId, imgW: work.w, imgH: work.h, pxPerCm: work.pxPerCm,
          outlinePx: p.outline.map(q => [Math.round(q[0]), Math.round(q[1])]),
          grainPx: p.grain.length === 2 ? p.grain : null,
          grainDeg,
          // Canonical geometry in centimetres — the photo is evidence, this is the pattern.
          geometry: {
            outlineCm: m.cm.map(q => [+q[0].toFixed(2), +q[1].toFixed(2)]),
            grainCm: p.grain.length === 2 ? p.grain.map(q => [+(q[0] / work.pxPerCm).toFixed(2), +(q[1] / work.pxPerCm).toFixed(2)]) : null,
          },
          widthCm: +m.w.toFixed(2), heightCm: +m.h.toFixed(2),
          areaCm2: +m.area.toFixed(1), perimCm: +m.perim.toFixed(1),
          status: verified ? "verified" : "draft",
          verification: !isNaN(mv) ? { measuredWidthCm: mv, deltaCm: +(mv - m.w).toFixed(2) } : null,
          createdAt: new Date().toISOString(),
        };
        await sSet("pattern:" + id, record);
        newEntries.push({
          id, code, name, garment: shared.garment, piece: p.piece, size: shared.size, set: shared.set,
          dbGarmentId: shared.dbGarmentId || null,
          grainDeg,
          imageId, cutQty: record.cutQty, mirror: p.mirror,
          widthCm: record.widthCm, heightCm: record.heightCm, areaCm2: record.areaCm2,
          status: record.status,
          outlineCm: m.cm.map(q => [+q[0].toFixed(2), +q[1].toFixed(2)]),
          createdAt: record.createdAt,
        });
      }
      try { const cs = (await sGet("capture-settings")) || {}; await sSet("capture-settings", { ...cs, lastPrefix: shared.prefix, lastSeamCm: shared.seamCm }); } catch { }
      await sSet("pattern-index", [...newEntries, ...existingIndex]);
      // Backbone hook: capturing patterns for a linked garment advances its
      // stage to "Pattern" — FORWARD ONLY. A stage you set further along is
      // never touched, and customised stage lists without "Pattern" are a
      // safe no-op. Non-fatal: a failure here never blocks the save.
      if (shared.dbGarmentId) {
        try {
          const ents = (await sGet("db-entries")) || [];
          const schema = await sGet("db-schema");
          const stages = (schema && Array.isArray(schema.statuses) && schema.statuses.length)
            ? schema.statuses
            : ["Silhouette", "Pattern", "Fabric design", "Ordered", "In production", "Ready"];
          const target = stages.indexOf("Pattern");
          const cur = ents.find(en => en.id === shared.dbGarmentId);
          if (target >= 0 && cur && stages.indexOf(cur.status || "") < target) {
            await sSet("db-entries", ents.map(en => en.id === shared.dbGarmentId ? { ...en, status: "Pattern" } : en));
          }
        } catch { }
      }
      if (continueCapturing && onSavedContinue) { onSavedContinue(newEntries); resetForNextCapture(); }
      else onSaved(newEntries);
    } catch (e) { setErr("Could not save — storage error. " + (e?.message || "")); }
    setBusy(false);
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <h2 style={{ fontFamily: FONT, fontWeight: 700, fontSize: 22, color: C.ink }}>Capture patterns</h2>
        <Btn kind="ghost" small onClick={onCancel}>Cancel</Btn>
      </div>
      <div className="flex items-center gap-2 mb-5 flex-wrap">
        {WIZ_STEPS.map((s, i) => (
          <div key={s} className="flex items-center gap-2">
            <div style={{
              fontFamily: MONO, fontSize: 12, padding: "4px 10px", borderRadius: 999,
              background: i === step ? C.ink : i < step ? C.blueSoft : "transparent",
              color: i === step ? C.onInk : i < step ? C.blue : C.inkSoft,
              border: `1px solid ${i === step ? C.ink : C.border}`,
            }}>{i < step ? "✓" : i + 1} {s}</div>
            {i < WIZ_STEPS.length - 1 && <div style={{ width: 14, height: 1, background: C.border }} />}
          </div>
        ))}
      </div>
      {err && <div style={{ background: "#FBEAE4", border: `1px solid ${C.mark}`, color: C.mark, borderRadius: 8, padding: "8px 12px", fontSize: 13, marginBottom: 12, fontFamily: FONT }}>{err}</div>}
      {/* pre-line: the tag calibration can report several findings at once and
          joins them with blank lines, which would otherwise run together */}
      {note && <div style={{ background: C.blueSoft, border: `1px solid ${C.blue}`, color: C.ink, borderRadius: 8, padding: "8px 12px", fontSize: 13, marginBottom: 12, fontFamily: FONT, whiteSpace: "pre-line" }}>{note}</div>}

      {step === 0 && (
        <div style={{ border: `2px dashed ${C.border}`, borderRadius: 14, padding: 40, textAlign: "center", background: C.panel }}>
          <div style={{ fontFamily: FONT, fontSize: 15, color: C.ink, marginBottom: 6 }}>
            Lay out <b>all pieces of the garment</b> flat and photograph them in one shot from above.
          </div>
          <div style={{ fontFamily: FONT, fontSize: 13, color: C.inkSoft, marginBottom: 18, maxWidth: 540, marginLeft: "auto", marginRight: "auto" }}>
            Use a plain, contrasting surface — auto-detection needs the table clearly darker or lighter than the patterns. Add an A4 sheet anywhere in frame for calibration.
          </div>
          <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={e => { handleFile(e.target.files?.[0]); e.target.value = ""; }} />
          <input ref={galleryRef} type="file" accept="image/*" className="hidden" onChange={e => { handleFile(e.target.files?.[0]); e.target.value = ""; }} />
          <div className="flex gap-2 justify-center flex-wrap">
            <Btn kind="blue" onClick={() => fileRef.current?.click()} disabled={busy}>{busy ? "Reading photo…" : "📷 Camera"}</Btn>
            <Btn kind="ghost" onClick={() => galleryRef.current?.click()} disabled={busy}>🖼 Choose from gallery</Btn>
          </div>
        </div>
      )}

      {step === 1 && rawUrl && (
        <div className="grid gap-4">
          {!calMethod && (
            <div className="grid gap-3 sm:grid-cols-2">
              {canReuse && (
                <button onClick={() => setCalMethod("reuse")}
                  style={{ textAlign: "left", background: C.blueSoft, border: `1px solid ${C.blue}`, borderRadius: 12, padding: 16, cursor: "pointer", gridColumn: "1 / -1" }}>
                  <div style={{ fontFamily: FONT, fontWeight: 700, fontSize: 15, color: C.blue }}>⟳ Reuse previous calibration</div>
                  <div style={{ fontFamily: FONT, fontSize: 13, color: C.inkSoft, marginTop: 4 }}>Camera hasn't moved since the last capture. Skips corner-tapping.</div>
                </button>
              )}
              <button onClick={() => { setCalMethod("tags"); setCalPts([]); setTagFit(null); }} disabled={busy}
                style={{ textAlign: "left", gridColumn: "1 / -1", background: "#E9F2E4", border: `1px solid #5E8C4A`, borderRadius: 12, padding: 16, cursor: busy ? "default" : "pointer" }}>
                <div style={{ fontFamily: FONT, fontWeight: 700, fontSize: 15, color: C.ink }}>◼ Four tag tiles around the layout <span style={{ fontWeight: 400, fontSize: 12, color: "#5E8C4A" }}>— most accurate</span></div>
                <div style={{ fontFamily: FONT, fontSize: 13, color: C.inkSoft, marginTop: 4 }}>
                  No tapping. Each tile is identified by the pattern printed on it, so nothing has to be guessed from position — and because the four sit at the corners of the whole layout rather than in one corner, pieces far from the reference stay accurate.
                </div>
              </button>
              <button onClick={runTargetDetect} disabled={busy}
                style={{ textAlign: "left", background: "#FBF3E2", border: `1px solid #D9A441`, borderRadius: 12, padding: 16, cursor: busy ? "default" : "pointer" }}>
                <div style={{ fontFamily: FONT, fontWeight: 700, fontSize: 15, color: C.ink }}>📐 Printed target sheet</div>
                <div style={{ fontFamily: FONT, fontSize: 13, color: C.inkSoft, marginTop: 4 }}>{busy ? busyMsg : "No tapping — finds the 4 printed marks on one A4 card automatically."}</div>
              </button>
              {[
                { k: "a4", t: "A4 sheet in photo", d: "Tap its 4 corners. Corrects perspective and sets true scale for the whole frame." },
                { k: "distance", t: "Known distance", d: "Tap 2 points, enter the real distance. Straight-on photos only." },
              ].map(o => (
                <button key={o.k} onClick={() => { setCalMethod(o.k); setCalPts([]); }}
                  style={{ textAlign: "left", background: C.panel, border: `1px solid ${C.border}`, borderRadius: 12, padding: 16, cursor: "pointer" }}>
                  <div style={{ fontFamily: FONT, fontWeight: 700, fontSize: 15, color: C.ink }}>{o.t}</div>
                  <div style={{ fontFamily: FONT, fontSize: 13, color: C.inkSoft, marginTop: 4 }}>{o.d}</div>
                </button>
              ))}
              <button onClick={() => downloadBlob("calibration-target-a4.html", "text/html", buildCalibrationTargetHTML())}
                style={{ textAlign: "left", gridColumn: "1 / -1", background: "none", border: "none", padding: "2px 4px", cursor: "pointer", fontFamily: FONT, fontSize: 12, color: C.blue }}>
                🖨 Don't have a target sheet yet? Print one (A4, one-time)
              </button>
            </div>
          )}

          {calMethod === "reuse" && !calPreview && (
            <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 12, padding: 16 }}>
              <div style={{ fontFamily: FONT, fontSize: 14, color: C.ink }}>
                Using the calibration saved {new Date(lastCal.savedAt).toLocaleString()}
                {lastCal.worldMethod === "tags" ? ` from ${lastCal.tagCal.usedIds?.length || TAG_IDS.length} tag tiles` : ""}. Only valid if camera and table haven't moved.
              </div>
              <div className="flex gap-2 mt-3">
                <Btn kind="ghost" small onClick={() => setCalMethod(null)}>Back</Btn>
                <Btn kind="blue" onClick={() => runCalibration()} disabled={busy}>{busy ? busyMsg : "Apply and continue"}</Btn>
              </div>
            </div>
          )}

          {calMethod === "tags" && !calPreview && (
            <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 12, padding: 16 }}>
              <div style={{ fontFamily: FONT, fontSize: 14, color: C.ink, fontWeight: 700 }}>Four tag tiles</div>
              <div style={{ fontFamily: FONT, fontSize: 13, color: C.inkSoft, marginTop: 6, lineHeight: 1.5 }}>
                Lay tile <b style={{ color: C.ink }}>#0 top-left, #1 top-right, #2 bottom-right, #3 bottom-left</b> — out at the corners of the whole layout, not bunched together. Tile #0 is what defines which way is up, so a photo taken sideways still comes out the right way round. Then measure between tile <b style={{ color: C.ink }}>centres</b> with a tape and type the two numbers in.
              </div>
              <div className="flex items-center gap-2 flex-wrap" style={{ fontFamily: FONT, fontSize: 13, color: C.inkSoft, marginTop: 12 }}>
                <span>Printed tile size:</span>
                <LenInput unit={unit} cm={tagTileCm} onCm={setTagTileCm} style={{ ...inputStyle, width: 100 }} />
                <span style={{ fontSize: 12 }}>— the whole square including its white border, as printed.</span>
              </div>
              <div className="flex items-center gap-2 flex-wrap" style={{ fontFamily: FONT, fontSize: 13, color: C.inkSoft, marginTop: 8 }}>
                <span>Centre of #0 → centre of #1:</span>
                <LenInput unit={unit} cm={tagSpanW} onCm={setTagSpanW} placeholder={unitLabel(unit)} style={{ ...inputStyle, width: 110 }} />
                <span style={{ marginLeft: 8 }}>Centre of #0 → centre of #3:</span>
                <LenInput unit={unit} cm={tagSpanH} onCm={setTagSpanH} placeholder={unitLabel(unit)} style={{ ...inputStyle, width: 110 }} />
              </div>
              <div style={{ fontFamily: FONT, fontSize: 12, color: C.inkSoft, marginTop: 6 }}>
                These two tape measurements are what set the scale for the whole photo — they can't be worked out from the picture, and getting them right to the centimetre is the difference between this method and the old card.
              </div>
              {tagFit && (
                <div style={{ marginTop: 12, fontFamily: MONO, fontSize: 12, color: C.inkSoft, background: C.blueSoft, borderRadius: 8, padding: "8px 10px" }}>
                  {tagFit.ok
                    ? <>Found tiles {tagFit.usedIds.map(id => "#" + id).join(" ")}{tagFit.droppedIds.length ? ` · ignored ${tagFit.droppedIds.map(id => "#" + id).join(" ")}` : ""} · fit {tagFit.rmsCm.toFixed(3)}cm · black square measures {(tagCmFromTileCm(Number(tagTileCm)) * tagFit.tagScale).toFixed(2)}cm</>
                    : <>Did not calibrate — see the message above.</>}
                </div>
              )}
              <div className="flex gap-2 mt-3 flex-wrap">
                <Btn kind="ghost" small onClick={() => { setCalMethod(null); setTagFit(null); }}>Change method</Btn>
                <Btn kind="blue" onClick={runTagCalibration} disabled={busy}>{busy ? busyMsg : "Find the tiles and calibrate"}</Btn>
              </div>
              <button onClick={() => downloadBlob(`calibration-tiles-${Number(tagTileCm) || 10}cm.html`, "text/html", buildTagSheetHTML(Number(tagTileCm)))}
                style={{ display: "block", background: "none", border: "none", padding: "8px 4px 0", cursor: "pointer", fontFamily: FONT, fontSize: 12, color: C.blue }}>
                🖨 Print the {TAG_IDS.length} tiles at {Number(tagTileCm) || 10}cm (one per page, one-time)
              </button>
            </div>
          )}

          {(calMethod === "a4" || calMethod === "target" || calMethod === "distance") && !calPreview && (
            <>
              <div style={{ fontFamily: FONT, fontSize: 13, color: C.inkSoft }}>
                {calMethod === "a4"
                  ? <>Tap the sheet's <b style={{ color: C.ink }}>4 corners — any order, as long as you go roughly around it</b> (we work out which is which). <b style={{ color: C.ink }}>Pinch or scroll to zoom, drag empty space to pan</b>; drag a point to refine, or press &amp; hold to place one precisely — a magnifier follows your finger. ({calPts.length}/4)</>
                  : calMethod === "target"
                  ? <>Tap the <b style={{ color: C.ink }}>4 printed marks — any order, as long as you go roughly around them</b> (we work out which is which). <b style={{ color: C.ink }}>Pinch or scroll to zoom, drag empty space to pan</b>; drag a point to refine, or press &amp; hold to place one precisely — a magnifier follows your finger. ({calPts.length}/4)</>
                  : <>Tap two points with a known distance between them. Pinch or scroll to zoom. ({calPts.length}/2)</>}
              </div>
              {calMethod === "a4" && (
                <div className="flex items-center gap-2 flex-wrap" style={{ fontFamily: FONT, fontSize: 13, color: C.inkSoft }}>
                  <span>Real sheet size:</span>
                  <LenInput unit={unit} cm={sheetWCm} onCm={setSheetWCm} style={{ ...inputStyle, width: 90 }} />
                  <span>×</span>
                  <LenInput unit={unit} cm={sheetHCm} onCm={setSheetHCm} style={{ ...inputStyle, width: 90 }} />
                  {(sheetWCm !== 21 || sheetHCm !== 29.7) && (
                    <button onClick={() => { setSheetWCm(21); setSheetHCm(29.7); }}
                      style={{ background: "none", border: "none", padding: "2px 4px", cursor: "pointer", fontFamily: FONT, fontSize: 12, color: C.blue }}>
                      Reset to A4
                    </button>
                  )}
                  <span style={{ fontSize: 12, color: C.inkSoft }}>— only change this if what you're tapping isn't a true A4 sheet (e.g. an older or different reference sheet).</span>
                </div>
              )}
              <Stage imgUrl={rawUrl} imgW={rawCanvas.width} imgH={rawCanvas.height}
                onPointerDown={calDown} onPointerMove={calMove} onPointerUp={calUp}
                hitTest={(pt, zz) => calPts.some(p => dist(p, pt) < zz * rawCanvas.width / 22)} loupe>
                {(z) => <>
                  {(calMethod === "a4" || calMethod === "target") && calPts.length >= 2 && (
                    <polygon points={calPts.map(p => p.join(",")).join(" ")} fill="rgba(61,90,200,0.12)" stroke={C.blue} strokeWidth={z * rawCanvas.width / 400} />
                  )}
                  {calMethod === "distance" && calPts.length === 2 && (
                    <line x1={calPts[0][0]} y1={calPts[0][1]} x2={calPts[1][0]} y2={calPts[1][1]}
                      stroke={C.mark} strokeWidth={z * rawCanvas.width / 300} strokeDasharray={`${z * rawCanvas.width / 100} ${z * rawCanvas.width / 200}`} />
                  )}
                  {calPts.map((p, i) => (
                    <g key={i}>
                      <line x1={p[0] - z * rawCanvas.width / 40} y1={p[1]} x2={p[0] + z * rawCanvas.width / 40} y2={p[1]} stroke={C.blue} strokeWidth={z * rawCanvas.width / 900} />
                      <line x1={p[0]} y1={p[1] - z * rawCanvas.width / 40} x2={p[0]} y2={p[1] + z * rawCanvas.width / 40} stroke={C.blue} strokeWidth={z * rawCanvas.width / 900} />
                      <circle cx={p[0]} cy={p[1]} r={z * rawCanvas.width / 60} fill="rgba(255,255,255,0.85)" stroke={C.blue} strokeWidth={z * rawCanvas.width / 400} />
                      <text x={p[0]} y={p[1]} textAnchor="middle" dominantBaseline="central" style={{ fontFamily: MONO, fontWeight: 700 }} fontSize={z * rawCanvas.width / 60} fill={C.blue}>{i + 1}</text>
                    </g>
                  ))}
                </>}
              </Stage>
              <div className="flex items-center gap-3 flex-wrap">
                {calMethod === "distance" && (
                  <LenInput unit={unit} cm={knownCm} onCm={setKnownCm} placeholder={`Distance in ${unitLabel(unit)}`} style={{ ...inputStyle, width: 160 }} />
                )}
                <Btn kind="ghost" small onClick={() => setCalPts([])}>Reset points</Btn>
                <Btn kind="ghost" small onClick={() => { setCalMethod(null); setCalPts([]); }}>Change method</Btn>
                <Btn kind="blue" disabled={calPts.length < needPts || busy} onClick={() => runCalibration()}>{busy ? busyMsg : "Calibrate"}</Btn>
              </div>
            </>
          )}

          {calPreview && (
            <>
              <div style={{ fontFamily: FONT, fontSize: 13, color: C.ink, background: C.blueSoft, border: `1px solid ${C.blue}`, borderRadius: 10, padding: "10px 12px" }}>
                Check it before tracing: the grid lines should look straight and evenly spaced, and anything you know the real size of should look right. If it's warped or skewed, tap Redo — a wrong corner is the usual cause, not the maths.
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <Btn kind="ghost" onClick={() => { setCalPreview(null); setCalPts([]); }}>↺ Redo corners</Btn>
                <Btn kind="blue" onClick={() => { finishCal(calPreview.canvas, calPreview.pxPerCm); setCalPreview(null); }}>✓ Looks right — start tracing</Btn>
              </div>
              <div style={{ maxWidth: `${Math.max(20, (calPreview.canvas.width / Math.max(1, calPreview.canvas.height)) * 64).toFixed(1)}vh`, margin: "0 auto" }}>
                <Stage imgUrl={calPreview.previewUrl} imgW={calPreview.canvas.width} imgH={calPreview.canvas.height} pxPerCm={calPreview.pxPerCm} hitTest={() => false} />
              </div>
            </>
          )}
        </div>
      )}

      {step === 2 && work && (
        <div className="grid gap-3">
          <div className="flex items-center gap-3 flex-wrap">
            <div style={{ fontFamily: MONO, fontSize: 11, color: work.pxPerCm < 5 ? C.mark : C.inkSoft }}>
              {work.pxPerCm.toFixed(1)} px/cm ({(10 / work.pxPerCm).toFixed(2)} mm/px){work.pxPerCm < 5 ? " — low res, consider a closer retake" : ""}
            </div>
            <div className="flex-1" />
            <Btn kind="gold" small onClick={runAutoDetect} disabled={busy}>{busy && busyMsg.startsWith("Detect") ? busyMsg : "✦ Auto-detect"}</Btn>
            <Btn kind="ghost" small onClick={runGeminiSegment} disabled={busy}>{busy && busyMsg.startsWith("Segmenting") ? busyMsg : "✦ AI Segment (Gemini)"}</Btn>
            <Btn kind="ghost" small onClick={runAILabels} disabled={busy || tracedCount === 0}>{busy && busyMsg.startsWith("Asking") ? busyMsg : "✦ Identify pieces"}</Btn>
            {pieces.length > 1 && (
              <Btn kind="ghost" small onClick={() => selectMode ? exitSelectMode() : setSelectMode(true)}>{selectMode ? "Cancel select" : "Select multiple"}</Btn>
            )}
          </div>

          {selectMode && (
            <div className="flex items-center gap-2 flex-wrap" style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 12, padding: "8px 12px" }}>
              <div style={{ fontFamily: FONT, fontSize: 13, color: C.ink, fontWeight: 600 }}>{selected.size} selected</div>
              {pieces.some(p => p._source === "auto") && (
                <Btn kind="ghost" small onClick={selectAllAutoDetected}>Select all auto-detected</Btn>
              )}
              <Btn kind="ghost" small onClick={() => setSelected(new Set(pieces.map((_, i) => i)))}>Select all</Btn>
              <div className="flex-1" />
              <Btn kind="blue" small onClick={mergeSelected} disabled={selected.size < 2}>Merge {selected.size >= 2 ? selected.size : ""}</Btn>
              <Btn kind="danger" small onClick={deleteSelected} disabled={selected.size === 0}>Delete {selected.size || ""}</Btn>
            </div>
          )}

          <div className="flex items-center gap-2 flex-wrap">
            {pieces.map((p, i) => {
              const done = p.outline.length >= 3;
              const isSel = selected.has(i);
              return (
                <button key={i}
                  onClick={() => selectMode ? toggleSelected(i) : (setActive(i), setTraceMode("outline"), setSelPt(null))}
                  style={{
                    fontFamily: FONT, fontWeight: 600, fontSize: 13, padding: "6px 12px", borderRadius: 999, cursor: "pointer",
                    background: selectMode ? (isSel ? C.blue : "transparent") : (i === active ? C.ink : "transparent"),
                    color: selectMode ? (isSel ? C.onInk : C.ink) : (i === active ? C.onInk : done ? C.ink : C.inkSoft),
                    border: `1px solid ${selectMode ? (isSel ? C.blue : C.border) : (i === active ? C.ink : done ? C.ink : C.border)}`,
                  }}>
                  {selectMode ? (isSel ? "☑ " : "☐ ") : ""}{p.piece || p._label}{done ? " ✓" : ""}
                </button>
              );
            })}
            {!selectMode && (
              <>
                <button onClick={addPiece} title="Add piece" style={{ fontFamily: FONT, fontWeight: 600, fontSize: 13, padding: "6px 10px", borderRadius: 999, cursor: "pointer", background: "transparent", color: C.blue, border: `1px dashed ${C.blue}` }}>+ piece</button>
                {pieces.length > 1 && (
                  <button onClick={() => removePiece(active)} title="Remove this piece" style={{ fontFamily: FONT, fontSize: 12, padding: "6px 8px", borderRadius: 999, cursor: "pointer", background: "none", border: "none", color: C.inkSoft }}>Remove ✕</button>
                )}
              </>
            )}
          </div>

          <button onClick={() => tipsOpen ? dismissTips() : setTipsOpen(true)}
            style={{ textAlign: "left", fontFamily: FONT, fontSize: 12, color: C.blue, background: "none", border: "none", cursor: "pointer", padding: 0, width: "fit-content" }}>
            {tipsOpen ? "▾" : "▸"} How to trace
          </button>
          {tipsOpen && (
            <div style={{ fontFamily: FONT, fontSize: 12, color: C.inkSoft, background: C.panel, border: `1px solid ${C.border}`, borderRadius: 10, padding: "10px 12px" }}>
              Tap empty space to add a point · tap an edge to insert one there · <b style={{ color: C.ink }}>drag an edge outward to bow it into a smooth arc</b> (armholes, necklines, sleeve caps) · drag a point to adjust it · press &amp; hold empty space for precise placement under the magnifier · press anywhere ON a curve and drag to reshape the whole arc · <b style={{ color: C.ink }}>tap any point without dragging to select it, then ✕ Delete point removes just that one</b>.
            </div>
          )}

          <div style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
            <div style={{ position: "sticky", top: 8, display: "flex", flexDirection: "column", gap: 6, background: C.panel, border: `1px solid ${C.border}`, borderRadius: 12, padding: 8, width: 116, flexShrink: 0, zIndex: 5 }}>
              <Btn kind={fitAll ? "blue" : "ghost"} small onClick={() => setFitAll(f => !f)}>⛶ Fit all</Btn>
              <div style={{ height: 1, background: C.border }} />
              {["outline", "grain"].map(m => (
                <button key={m} onClick={() => { setTraceMode(m); setSelPt(null); }}
                  style={{
                    fontFamily: FONT, fontWeight: 600, fontSize: 12, padding: "6px 8px", borderRadius: 8, cursor: "pointer", textAlign: "left",
                    background: traceMode === m ? C.blue : "transparent",
                    color: traceMode === m ? C.onInk : C.ink, border: `1px solid ${traceMode === m ? C.blue : C.border}`,
                  }}>
                  {m === "outline" ? `Outline (${ap.outline.filter(pp => pp.length < 3).length})` : `Grain (${ap.grain.length}/2)`}
                </button>
              ))}
              <div style={{ height: 1, background: C.border }} />
              <Btn kind="ghost" small disabled={!canUndo} onClick={undoTrace}>↶ Undo</Btn>
              <Btn kind="danger" small disabled={!selPt} onClick={deleteSelPt}>✕ Delete pt</Btn>
              <Btn kind="ghost" small onClick={() => { pushHist(); patchActive(p => traceMode === "outline" ? { ...p, outline: [] } : { ...p, grain: [] }); setSelPt(null); }}>Clear</Btn>
              <div style={{ height: 1, background: C.border }} />
              <Btn kind={checkMode ? "blue" : "ghost"} small onClick={() => { setCheckMode(v => !v); setCheckPts([]); }} title="Tap two points a known distance apart to confirm the scale is right — before you trace, not after">
                📏 {checkMode ? "Checking…" : "Quick check"}
              </Btn>
              {checkMode && checkPts.length === 2 && (
                <div style={{ fontFamily: MONO, fontSize: 12, fontWeight: 700, color: C.ink, textAlign: "center" }}>
                  {fmtUnit(dist(checkPts[0], checkPts[1]) / work.pxPerCm, unit)} {unitLabel(unit)}
                </div>
              )}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={fitAll ? { maxWidth: `${Math.max(20, (work.w / Math.max(1, work.h)) * 66).toFixed(1)}vh`, margin: "0 auto" } : undefined}>

          <Stage imgUrl={work.url} imgW={work.w} imgH={work.h} pxPerCm={work.pxPerCm}
            onPointerDown={traceDown} onPointerMove={traceMove} onPointerUp={traceUp}
            loupe
            hitTest={(pt, zz) => {
              if (checkMode) return false;
              const arr = traceMode === "outline" ? ap.outline : ap.grain;
              if (arr.some(p => dist(p, pt) < zz * hitRadius)) return true;
              return traceMode === "outline" && ap.outline.length >= 3 && nearestSegment(ap.outline, pt, zz * hitRadius) >= 0;
            }}>
            {(z) => <>
              {pieces.map((p, i) => i !== active && p.outline.length >= 2 && (
                <polygon key={i} points={p.outline.map(q => [q[0], q[1]].join(",")).join(" ")}
                  fill="rgba(242,239,230,0.06)" stroke="rgba(242,239,230,0.45)" strokeWidth={z * work.w / 500} strokeLinejoin="round" />
              ))}
              {ap.outline.length >= 2 && (
                <polygon points={ap.outline.map(p => [p[0], p[1]].join(",")).join(" ")}
                  fill="rgba(242,239,230,0.14)" stroke={C.chalk} strokeWidth={z * work.w / 350}
                  strokeLinejoin="round" strokeDasharray={`${z * work.w / 120} ${z * work.w / 240}`} />
              )}
              {ap.outline.map((p, i) => {
                const isSel = traceMode === "outline" && selPt && selPt.which === "outline" && selPt.idx === i;
                const isAnchor = p.length < 3;
                if (isAnchor) {
                  return (
                    <circle key={i} cx={p[0]} cy={p[1]} r={isSel ? z * work.w / 65 : z * work.w / 90}
                      fill={isSel ? C.mark : (i === ap.outline.length - 1 && traceMode === "outline" ? C.blue : "#fff")}
                      stroke={isSel ? C.mark : C.blue} strokeWidth={z * work.w / 600} />
                  );
                }
                // arc-sample point — previously invisible; now a small dim dot,
                // enlarged and marked when selected for deletion
                return (
                  <circle key={i} cx={p[0]} cy={p[1]} r={isSel ? z * work.w / 75 : z * work.w / 220}
                    fill={isSel ? C.mark : "rgba(242,239,230,0.55)"}
                    stroke={isSel ? C.mark : "none"} strokeWidth={z * work.w / 700} />
                );
              })}
              {ap.grain.length === 2 && (
                <line x1={ap.grain[0][0]} y1={ap.grain[0][1]} x2={ap.grain[1][0]} y2={ap.grain[1][1]} stroke={C.mark} strokeWidth={z * work.w / 350} />
              )}
              {ap.grain.map((p, i) => {
                const isSel = traceMode === "grain" && selPt && selPt.which === "grain" && selPt.idx === i;
                return <circle key={"g" + i} cx={p[0]} cy={p[1]} r={isSel ? z * work.w / 65 : z * work.w / 100}
                  fill={C.mark} stroke={isSel ? "#fff" : "none"} strokeWidth={z * work.w / 500} />;
              })}

              {checkMode && checkPts.length >= 1 && (
                <>
                  {checkPts.length === 2 && (
                    <line x1={checkPts[0][0]} y1={checkPts[0][1]} x2={checkPts[1][0]} y2={checkPts[1][1]}
                      stroke={C.gold} strokeWidth={work.w / 300} strokeDasharray={`${work.w / 100} ${work.w / 200}`} />
                  )}
                  {checkPts.map((p, i) => <circle key={"chk" + i} cx={p[0]} cy={p[1]} r={work.w / 100} fill={C.gold} />)}
                </>
              )}
            </>}
          </Stage>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <Stat label={`${ap._label} width`} value={activeM ? fmtUnit(activeM.w, unit) : "—"} unit={unitLabel(unit)} />
            <Stat label="Height" value={activeM ? fmtUnit(activeM.h, unit) : "—"} unit={unitLabel(unit)} />
            <Stat label="Area" value={activeM ? (activeM.area / 10000).toFixed(3) : "—"} unit="m²" />
            <Stat label="Pieces traced" value={`${tracedCount}/${pieces.length}`} unit="" accent />
          </div>

          <div className="flex justify-between">
            <Btn kind="ghost" onClick={() => setStep(1)}>Back</Btn>
            <Btn kind="blue" disabled={!allTraced || tracedCount === 0} onClick={() => setStep(3)}>
              Continue with {tracedCount} piece{tracedCount !== 1 ? "s" : ""}
            </Btn>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="grid gap-4">
          <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 14, padding: 20 }}>
            <div style={{ fontFamily: MONO, fontSize: 11, letterSpacing: "0.1em", textTransform: "uppercase", color: C.inkSoft, marginBottom: 12 }}>
              Garment — shared by all {pieces.length} piece{pieces.length !== 1 ? "s" : ""}
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="sm:col-span-3">
                <Field label="Garment (Database link) — pick this first; it fills in the fields below">
                  {(() => {
                    // The old <select> showed `#{patternNo} · name (set N)`.
                    // patternNo is the field labelled "Garment No." in the
                    // Database — NOT the serial shown in the table's S.NO
                    // column, which is what rows are actually read by. So the
                    // number here didn't match the number on screen there,
                    // and when patternNo was blank (common) the prefix
                    // vanished entirely, leaving every unnamed garment as an
                    // identical "unnamed" line with no way to tell them
                    // apart. Serial leads now, patternNo is labelled as such,
                    // and vendor/stage disambiguate the rest.
                    const label = (g) => `#${g.serial ?? "?"} ${g.name || "unnamed"}`;
                    const sub = (g) => [
                      g.patternNo ? `garment no. ${g.patternNo}` : "",
                      g.setNo ? `set ${g.setNo}` : "",
                      g.vendor || "",
                      g.status || "",
                    ].filter(Boolean).join(" · ");
                    const needle = garmentQ.trim().toLowerCase();
                    const list = (needle
                      ? dbGarments.filter(g => `${label(g)} ${sub(g)}`.toLowerCase().includes(needle))
                      : dbGarments
                    ).slice().sort((a, b) => (b.serial || 0) - (a.serial || 0)); // newest first — most captures are for recent garments
                    const chosen = dbGarments.find(x => x.id === shared.dbGarmentId);
                    if (chosen) {
                      return (
                        <div className="flex items-center gap-2 flex-wrap"
                          style={{ background: C.chalk, border: `1px solid ${C.border}`, borderRadius: 8, padding: "8px 12px" }}>
                          <span style={{ fontFamily: FONT, fontSize: 14, fontWeight: 600, color: C.ink }}>{label(chosen)}</span>
                          {sub(chosen) && <span style={{ fontFamily: MONO, fontSize: 11, color: C.inkSoft }}>{sub(chosen)}</span>}
                          <span style={{ flex: 1 }} />
                          <Btn kind="ghost" small onClick={() => { setShared(sh => ({ ...sh, dbGarmentId: "" })); setGarmentQ(""); }}>Change</Btn>
                        </div>
                      );
                    }
                    return (
                      <div>
                        <input style={inputStyle} value={garmentQ} onChange={e => setGarmentQ(e.target.value)}
                          placeholder={dbGarments.length ? `Search ${dbGarments.length} garments — name, number, set, vendor…` : "No garments in the Database yet"} />
                        <div style={{ maxHeight: 210, overflowY: "auto", border: `1px solid ${C.border}`, borderRadius: 8, marginTop: 6 }}>
                          {list.length === 0 && (
                            <div style={{ fontFamily: FONT, fontSize: 13, color: C.inkSoft, padding: "10px 12px" }}>
                              {dbGarments.length ? "No garment matches that." : "Add garments in the Database to link captures to them."}
                            </div>
                          )}
                          {list.slice(0, 60).map(g => (
                            <button key={g.id} onClick={() => {
                              setShared(sh => ({
                                ...sh, dbGarmentId: g.id,
                                garment: sh.garment || (g.garmentTypes || [])[0] || sh.garment,
                                set: sh.set || (g.setNo ? `Set ${g.setNo}` : sh.set),
                              }));
                              setGarmentQ("");
                            }}
                              style={{ display: "block", width: "100%", textAlign: "left", background: "transparent", border: "none", borderBottom: `1px solid ${C.borderSoft}`, padding: "8px 12px", cursor: "pointer" }}>
                              <div style={{ fontFamily: FONT, fontSize: 13.5, fontWeight: 600, color: C.ink }}>{label(g)}</div>
                              {sub(g) && <div style={{ fontFamily: MONO, fontSize: 11, color: C.inkSoft }}>{sub(g)}</div>}
                            </button>
                          ))}
                          {list.length > 60 && (
                            <div style={{ fontFamily: MONO, fontSize: 11, color: C.inkSoft, padding: "8px 12px" }}>
                              +{list.length - 60} more — keep typing to narrow.
                            </div>
                          )}
                        </div>
                        <div style={{ fontFamily: FONT, fontSize: 12, color: C.inkSoft, marginTop: 6 }}>
                          Leave unpicked to fill the fields below by hand.
                        </div>
                      </div>
                    );
                  })()}
                </Field>
              </div>
              <Field label="Garment">
                <input style={inputStyle} value={shared.garment} placeholder="Shirt, Kurta, Jacket…" onChange={e => setShared({ ...shared, garment: e.target.value })} />
                <Chips options={GARMENT_SUGGESTIONS} onPick={g => setShared(sh => ({ ...sh, garment: g, set: sh.set || (g + (sh.size ? " " + sh.size : "")).trim() }))} />
              </Field>
              <Field label="Base size">
                <input style={inputStyle} value={shared.size} placeholder="M, 38, Free…" onChange={e => setShared({ ...shared, size: e.target.value })} />
              </Field>
              <Field label="Code prefix (auto-numbering)">
                <input style={inputStyle} value={shared.prefix} placeholder="e.g. OSB" onChange={e => setShared({ ...shared, prefix: e.target.value })} />
              </Field>
              <Field label="Garment group — with lots of similar garments, give each a code so they're easy to tell apart">
                <div className="flex gap-2">
                  <input style={{ ...inputStyle, flex: 1 }} value={shared.set} list="existing-sets"
                    placeholder="e.g. Kurta Full Sleeve Red Motif" onChange={e => setShared({ ...shared, set: e.target.value })} />
                  <Btn kind="ghost" small onClick={assignGroupCode}>🔢 Assign code</Btn>
                </div>
                <datalist id="existing-sets">{existingSets.map(s => <option key={s} value={s} />)}</datalist>
                <Chips options={["Auto: garment + size", ...groups.slice(0, 6).map(g => `${g.code} — ${g.name}`)]}
                  onPick={(v) => setShared(sh => ({ ...sh, set: v === "Auto: garment + size" ? ((sh.garment + (sh.size ? " " + sh.size : "")).trim() || sh.set) : v }))} />
              </Field>
              <Field label={`Seam allowance (${unitLabel(unit)})`}>
                <LenInput unit={unit} cm={shared.seamCm} onCm={v => setShared({ ...shared, seamCm: v })} />
              </Field>
              <Field label="Notes">
                <input style={inputStyle} value={shared.notes} onChange={e => setShared({ ...shared, notes: e.target.value })} />
              </Field>
            </div>
          </div>

          <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 14, padding: 20 }}>
            <div style={{ fontFamily: MONO, fontSize: 11, letterSpacing: "0.1em", textTransform: "uppercase", color: C.inkSoft, marginBottom: 12 }}>Pieces</div>
            <div className="grid gap-3">
              {pieces.map((p, i) => (
                <div key={i} className="grid gap-2 sm:grid-cols-4 items-end"
                  style={{ paddingBottom: 12, borderBottom: i < pieces.length - 1 ? `1px solid ${C.border}` : "none" }}>
                  {/* The piece being described, shown next to the fields.
                      Without this the only identifier is "Piece 3" — you had
                      to hold the shape in your head or go back a step to
                      check which one you were naming. Size and cut area come
                      along too, since they're often what tells two similar
                      outlines apart. */}
                  <div className="sm:col-span-4 flex items-center gap-3"
                    style={{ background: C.chalk, border: `1px solid ${C.borderSoft}`, borderRadius: 10, padding: "8px 10px", marginBottom: 4 }}>
                    <span style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 8, padding: 4, lineHeight: 0, flexShrink: 0 }}>
                      <MiniPiece pts={p.outline} grain={p.grain} size={54} title={p.name || p._label} />
                    </span>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontFamily: FONT, fontSize: 13.5, fontWeight: 700, color: C.ink }}>
                        {p._label}{p.name ? ` — ${p.name}` : ""}
                      </div>
                      <div style={{ fontFamily: MONO, fontSize: 11.5, color: C.inkSoft }}>
                        {allMeasures[i]
                          ? `${fmtUnit(allMeasures[i].w, unit)} × ${fmtUnit(allMeasures[i].h, unit)} ${unitLabel(unit)} · ${(allMeasures[i].area / 10000).toFixed(3)} m²${p.grain && p.grain.length >= 2 ? " · grain set" : " · no grain"}`
                          : "not traced"}
                      </div>
                    </div>
                    <span style={{ flex: 1 }} />
                    <Btn kind="ghost" small onClick={() => { setActive(i); setTraceMode("outline"); setSelPt(null); setStep(2); }}>
                      Edit outline
                    </Btn>
                  </div>
                  <Field label={`${p._label} — name`}>
                    <input style={inputStyle} value={p.name} placeholder="e.g. Front"
                      onChange={e => setPieces(ps => ps.map((q, j) => j === i ? { ...q, name: e.target.value } : q))} />
                    <Chips options={NAME_SUGGESTIONS} onPick={nm => setPieces(ps => ps.map((q, j) => j === i ? { ...q, name: nm, piece: PIECE_TYPES.includes(nm) ? nm : q.piece } : q))} />
                  </Field>
                  <Field label="Section / group">
                    <select style={inputStyle} value={PIECE_TYPES.includes(p.piece) ? p.piece : ""}
                      onChange={e => setPieces(ps => ps.map((q, j) => j === i ? { ...q, piece: e.target.value } : q))}>
                      <option value="">— select —</option>
                      {PIECE_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                    </select>
                  </Field>
                  <Field label="Cut qty">
                    <input style={inputStyle} value={p.cutQty} inputMode="numeric"
                      onChange={e => setPieces(ps => ps.map((q, j) => j === i ? { ...q, cutQty: e.target.value } : q))} />
                  </Field>
                  <label className="flex items-center gap-2 pb-2" style={{ fontFamily: FONT, fontSize: 13, color: C.ink }}>
                    <input type="checkbox" checked={p.mirror}
                      onChange={e => setPieces(ps => ps.map((q, j) => j === i ? { ...q, mirror: e.target.checked } : q))} />
                    Mirrored pair
                  </label>
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-between">
            <Btn kind="ghost" onClick={() => setStep(2)}>Back</Btn>
            <Btn kind="blue" onClick={() => setStep(4)}>Review</Btn>
          </div>
        </div>
      )}

      {step === 4 && work && (
        <div className="grid gap-4">
          <div style={{ fontFamily: FONT, fontSize: 13, color: C.inkSoft }}>
            Verify before these become master patterns: tape-measure each piece's WIDTH (widest left–right span) and type it below. Within ±0.5 cm (or 1%) → saved 🟢 VERIFIED; blank or off → 🟠 DRAFT.
            Codes: <b style={{ fontFamily: MONO, color: C.ink }}>{(shared.prefix || "PAT").toUpperCase()}-…</b> continuing your existing numbering.
          </div>
          <Stage imgUrl={work.url} imgW={work.w} imgH={work.h} pxPerCm={work.pxPerCm} cursor="default" hitTest={() => false}>
            {pieces.map((p, i) => (
              <g key={i}>
                <polygon points={p.outline.map(q => [q[0], q[1]].join(",")).join(" ")}
                  fill="rgba(242,239,230,0.15)" stroke={C.chalk} strokeWidth={work.w / 320} strokeLinejoin="round" />
                {p.grain.length === 2 && (
                  <line x1={p.grain[0][0]} y1={p.grain[0][1]} x2={p.grain[1][0]} y2={p.grain[1][1]} stroke={C.mark} strokeWidth={work.w / 320} />
                )}
                {p.outline.length >= 3 && (() => {
                  const b = bbox(p.outline);
                  return (
                    <text x={(b.minX + b.maxX) / 2} y={(b.minY + b.maxY) / 2} textAnchor="middle"
                      fontSize={work.w / 40} fill="#fff" stroke={C.ink} strokeWidth={work.w / 600} paintOrder="stroke"
                      style={{ fontFamily: MONO, fontWeight: 700 }}>
                      {p.name || p.piece || p._label}
                    </text>
                  );
                })()}
              </g>
            ))}
          </Stage>
          <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 14, padding: 16 }}>
            {pieces.map((p, i) => {
              const m = allMeasures[i];
              return (
                <div key={i} className="flex items-center justify-between flex-wrap gap-2"
                  style={{ padding: "8px 0", borderBottom: i < pieces.length - 1 ? `1px solid ${C.border}` : "none" }}>
                  <div style={{ fontFamily: FONT, fontWeight: 600, fontSize: 14, color: C.ink }}>
                    {p.name || p._label}{p.piece && <span style={{ color: C.inkSoft, fontWeight: 400 }}> · {p.piece}</span>}
                    <span style={{ color: C.inkSoft, fontWeight: 400 }}> · cut {p.cutQty}{p.mirror ? " (mirrored)" : ""}</span>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <div style={{ fontFamily: MONO, fontSize: 13, color: C.blue }}>
                      {m ? `${fmtUnit(m.w, unit)} × ${fmtUnit(m.h, unit)} ${unitLabel(unit)} · ${(m.area / 10000).toFixed(3)} m²` : "—"}
                    </div>
                    <LenInput unit={unit} cm={verifyVals[i] ?? ""} onCm={v => setVerifyVals(vv => ({ ...vv, [i]: v }))}
                      placeholder={`tape width ${unitLabel(unit)}`}
                      style={{ ...inputStyle, width: 118, padding: "6px 8px", fontSize: 13 }} />
                    {(() => {
                      const mv = parseFloat(verifyVals[i]);
                      if (!m || isNaN(mv)) return <span style={{ fontFamily: MONO, fontSize: 12, color: C.inkSoft }}>unverified</span>;
                      const d = Math.abs(mv - m.w);
                      const ok = d <= Math.max(0.5, m.w * 0.01);
                      return <span style={{ fontFamily: MONO, fontSize: 12, fontWeight: 700, color: ok ? "#2C7A4B" : C.mark }}>{ok ? `✓ Δ ${d.toFixed(1)} cm` : `⚠ Δ ${d.toFixed(1)} cm`}</span>;
                    })()}
                  </div>
                </div>
              );
            })}
          </div>
          {(() => {
            const bad = pieces.map((pp, i) => ({ pp, m: allMeasures[i], mv: parseFloat(verifyVals[i]) }))
              .filter(x => x.m && !isNaN(x.mv) && Math.abs(x.mv - x.m.w) > Math.max(0.5, x.m.w * 0.01));
            return bad.length ? (
              <div style={{ background: "#FBEAE4", border: `1px solid ${C.mark}`, color: C.mark, borderRadius: 8, padding: "10px 12px", fontSize: 13, fontFamily: FONT }}>
                ⚠ SCALE WARNING — {bad.map(x => x.pp.name || x.pp._label).join(", ")} differ{bad.length === 1 ? "s" : ""} from the tape beyond tolerance. Most likely the A4 corners are off: go back and recalibrate before trusting this capture. Affected pieces will save as DRAFT.
              </div>
            ) : null;
          })()}
          <div className="flex justify-between">
            <Btn kind="ghost" onClick={() => setStep(3)}>Back</Btn>
            <div className="flex gap-2">
              {onSavedContinue && (
                <Btn kind="ghost" onClick={() => save(true)} disabled={busy}>{busy ? busyMsg : "📸 Save & capture next"}</Btn>
              )}
              <Btn kind="blue" onClick={() => save(false)} disabled={busy}>{busy ? busyMsg : `Save ${pieces.length} piece${pieces.length !== 1 ? "s" : ""} to library`}</Btn>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================================================
   MARKER STUDIO — true polygon nesting
   ============================================================ */

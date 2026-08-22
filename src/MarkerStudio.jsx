import { useState, useEffect, useRef, useMemo } from "react";
import { C, FONT, MONO, SET_PALETTE, hexToRgba } from "./theme.js";
import { bbox, groupedComparator, instDims, instPolyAt, nestPolygons, nestSymmetric, pointInPoly, polygonArea, polysCollide } from "./geometry.js";
import { buildTiledPrintHTML, buildTrueSizeSVG, downloadBlob, outlineToSvgPath } from "./exports.js";
import { driveUpload } from "./drive.js";
import { sDel, sGet, sSet } from "./storage.js";
import { LenInput, fmtUnit, unitLabel, useUnit } from "./units.jsx";
import { Sect, Btn, Field, Stat, inputStyle } from "./ui.jsx";
import { Stage } from "./Stage.jsx";
import { patternsForGarment } from "./links.js";

export function MarkerStudio({ index, onBack, onDirty }) {
  const { unit } = useUnit();
  const [phase, setPhase] = useState("setup");
  const [selectedSets, setSelectedSets] = useState([]); // [] = all sets

  const [fabricW, setFabricW] = useState("140");
  const [fabricL, setFabricL] = useState("");
  const [gap, setGap] = useState("0.5");
  const [respectGrain, setRespectGrain] = useState(true);
  const [repX, setRepX] = useState("");
  const [repY, setRepY] = useState("");
  const [snapRepeat, setSnapRepeat] = useState(false);
  const [qty, setQty] = useState({});
  const [grainOk, setGrainOk] = useState({}); // patternId -> true when the piece may lie cross-grain (90/270)

  const [insts, setInsts] = useState([]);
  const [sel, setSel] = useState(null);
  const [drag, setDrag] = useState(null);
  const [fitAll, setFitAll] = useState(true); // constrain table height to the viewport so the whole layout is visible
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState("");

  const [savedMarkers, setSavedMarkers] = useState([]);
  const [markerName, setMarkerName] = useState("");
  const [fabrics, setFabrics] = useState([]);
  const [fabricId, setFabricId] = useState("");
  const [divisions, setDivisions] = useState([]); // weft-change lines: { atCm, label, color, fromCm }
  const [orderId, setOrderId] = useState("");
  const [dbOrders, setDbOrders] = useState([]);
  const [dbGarments, setDbGarments] = useState([]);
  const [dbGarmentId, setDbGarmentId] = useState("");
  const linkedGarmentName = useMemo(() => {
    if (!dbGarmentId) return "";
    const g = dbGarments.find(x => x.id === dbGarmentId);
    return g ? `#${g.serial || "?"} ${g.name || "unnamed"}` : "";
  }, [dbGarmentId, dbGarments]);
  const setName = linkedGarmentName || selectedSets.join(" + "); // derived display label, used throughout below
  const [fabricImg, setFabricImg] = useState(null); // { url, w, h } — a repeat/swatch photo
  const [showFabric, setShowFabric] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  const [showGrainGuides, setShowGrainGuides] = useState(false); // faint vertical lines every 10 cm — a straight reference to eyeball every piece's grain arrow against, all at once
  const [fabricOpacity, setFabricOpacity] = useState(0.9);
  const [driveCfg, setDriveCfg] = useState(null);
  const [showManualSets, setShowManualSets] = useState(false); // reveal pattern-set checkboxes without a garment link
  const [showAdvanced, setShowAdvanced] = useState(false); // fabric library / order override / gap / print repeat / photo
  const fabricFileRef = useRef(null);
  const fabricCamRef = useRef(null);

  const pickFabric = async (id) => {
    setFabricId(id);
    if (!id) return;
    const f = fabrics.find(x => x.id === id);
    if (!f) return;
    if (f.widthCm) setFabricW(String(f.widthCm));
    setRepX(f.repX ? String(f.repX) : "");
    setRepY(f.repY ? String(f.repY) : "");
    if (f.hasImg) {
      const url = await sGet("fabimg:" + id);
      if (url) {
        const img = new Image();
        await new Promise(res => { img.onload = res; img.onerror = res; img.src = url; });
        setFabricImg({ url, w: img.width || 600, h: img.height || 400 });
      }
    } else setFabricImg(null);
    setToast(`Fabric "${f.name}" applied — width, repeat and photo filled in.`);
  };

  const handleFabricPhoto = async (f) => {
    if (!f) return;
    try {
      const url = URL.createObjectURL(f);
      const img = new Image();
      await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
      const scale = Math.min(1, 600 / Math.max(img.width, img.height));
      const cv = document.createElement("canvas");
      cv.width = Math.round(img.width * scale); cv.height = Math.round(img.height * scale);
      cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(url);
      setFabricImg({ url: cv.toDataURL("image/jpeg", 0.8), w: cv.width, h: cv.height });
      setToast("Fabric photo loaded — set Print repeat X to the real width it covers.");
    } catch { setToast("Couldn't read that image."); }
  };

  const sets = useMemo(() => [...new Set(index.map(p => p.set).filter(Boolean))], [index]);
  // Via the shared resolver, so this matches Database and Library exactly.
  // Note this now also picks up the legacy-set fallback that the local
  // implementation here lacked: a garment carrying a linkedGroup gets its
  // set-named patterns too, not only its directly-linked ones.
  const linkedPieces = useMemo(() => {
    const g = dbGarments.find(x => x.id === dbGarmentId);
    return g ? patternsForGarment(index, g) : [];
  }, [index, dbGarmentId, dbGarments]);
  // Candidate pieces: the real Database link wins whenever a garment is
  // selected and has ANY directly-linked pieces — this is the fix. The old
  // logic only ever matched pieces by the free-text "set" label, so a piece
  // linked via dbGarmentId but never given a set name was invisible here.
  // Manual set-selection remains the fallback for markers not tied to one
  // garment, or a garment with nothing linked yet.
  const candidates = useMemo(() => {
    if (dbGarmentId && linkedPieces.length) return linkedPieces;
    return index.filter(p => selectedSets.length === 0 || selectedSets.includes(p.set));
  }, [index, selectedSets, dbGarmentId, linkedPieces]);

  useEffect(() => {
    const q = {};
    for (const p of candidates) q[p.id] = p.cutQty || 1;
    setQty(q);
  }, [candidates]);

  useEffect(() => { (async () => {
    const ml = (await sGet("marker-list")) || [];
    setSavedMarkers(ml);
    setDriveCfg(await sGet("drive-settings"));
    setFabrics((await sGet("fabric-list")) || []);
    setDbOrders((await sGet("db-orders")) || []);
    setDbGarments((await sGet("db-entries")) || []);
    setGrainOk((await sGet("grain-policy")) || {});

    // Markers saved before the summary carried dbGarmentId/patternIds can't
    // answer "which markers use this garment". Backfill them once by reading
    // each full record, then rewrite the list so this never runs again.
    // Guarded on `patternIds` being absent specifically — an empty array is a
    // valid answer (a marker with no linked pieces) and must not re-trigger.
    const stale = ml.filter(m => !Array.isArray(m.patternIds));
    if (!stale.length) return;
    let changed = false;
    const filled = await Promise.all(ml.map(async m => {
      if (Array.isArray(m.patternIds)) return m;
      try {
        const full = await sGet("marker:" + m.id);
        if (!full) return m;
        changed = true;
        return { ...m, dbGarmentId: full.dbGarmentId || "", patternIds: [...new Set((full.insts || []).map(it => it.patternId).filter(Boolean))] };
      } catch { return m; }
    }));
    if (changed) { setSavedMarkers(filled); sSet("marker-list", filled).catch(() => { }); }
  })(); }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 3000);
    return () => clearTimeout(t);
  }, [toast]);

  const toggleGrainOk = async (pid) => {
    const next = { ...grainOk, [pid]: !grainOk[pid] };
    if (!next[pid]) delete next[pid];
    setGrainOk(next);
    try { await sSet("grain-policy", next); } catch { }
  };

  const fw = parseFloat(fabricW) || 140;
  const fl = parseFloat(fabricL) || 0;
  const g = Math.max(0, parseFloat(gap) || 0);
  const rX = parseFloat(repX) || 0;
  const rY = parseFloat(repY) || 0;
  const assumedRep = !(rX > 0) && !!fabricImg; // photo visible but not to scale yet
  const tileW = rX > 0 ? rX : (fabricImg ? Math.max(10, fw / 4) : 0);
  const tileH = tileW > 0 ? (rY > 0 ? rY : (fabricImg ? tileW * fabricImg.h / fabricImg.w : 0)) : 0;
  const effRepX = rX > 0 ? rX : 0;
  const effRepY = rY > 0 ? rY : (rX > 0 && tileH > 0 ? tileH : 0);

  const buildInstances = () => {
    const list = [];
    for (const p of candidates) {
      const n = parseInt(qty[p.id]) || 0;
      if (!n || !p.outlineCm || p.outlineCm.length < 3) continue;
      const b = bbox(p.outlineCm);
      const norm = p.outlineCm.map(q => [q[0] - b.minX, q[1] - b.minY]);
      const w = b.maxX - b.minX, h = b.maxY - b.minY;
      for (let k = 0; k < n; k++) {
        const mir = p.mirror && k % 2 === 1;
        list.push({
          key: p.id + ":" + k, patternId: p.id,
          label: (p.code ? p.code + " " : "") + (p.name || "piece") + (mir ? " (m)" : ""),
          setLabel: p.set || p.garment || "Ungrouped",
          pts: norm, w, h, x: 0, y: 0, rot: 0, mir, locked: false, rot90ok: !!grainOk[p.id], grainDeg: p.grainDeg || 0,
        });
      }
    }
    return list;
  };

  // dirty tracking: a table layout is "unsaved marker layout" until saved;
  // any change after a save makes it dirty again.
  const justSaved = useRef(true);
  const skipInstsEffect = useRef(false);
  useEffect(() => {
    if (phase !== "table") { onDirty && onDirty(null); return; }
    if (skipInstsEffect.current) skipInstsEffect.current = false;
    else justSaved.current = false;
    onDirty && onDirty(justSaved.current ? null : "marker layout");
  }, [insts, phase]);
  useEffect(() => () => { onDirty && onDirty(null); }, []);

  const openTable = () => {
    const list = buildInstances();
    if (!list.length) { setToast("Nothing to arrange — select a set with traced pieces and quantities."); return; }
    setBusy(true);
    setTimeout(() => {
      const skipped = nestPolygons(list, fw, g, !respectGrain);
      skipInstsEffect.current = true; justSaved.current = false;
      setInsts(list); setSel(null); setPhase("table"); setBusy(false); setNestMethod("efficient");
      if (skipped.length) setToast(`Couldn't fit: ${skipped.join(", ")} — wider than the fabric?`);
    }, 30);
  };

  const setColors = useMemo(() => {
    const labels = [...new Set(insts.map(it => it.setLabel))].sort();
    const map = {};
    labels.forEach((l, i) => { map[l] = SET_PALETTE[i % SET_PALETTE.length]; });
    return map;
  }, [insts]);
  const multiSet = useMemo(() => new Set(insts.map(it => it.setLabel)).size > 1, [insts]);

  const usedLen = useMemo(() => {
    let m = 0;
    for (const it of insts) { const b = bbox(instPolyAt(it)); m = Math.max(m, b.maxY); }
    return m;
  }, [insts]);

  const pieceArea = useMemo(() => insts.reduce((s, it) => s + polygonArea(it.pts), 0), [insts]);
  const efficiency = usedLen > 0 ? (pieceArea / (fw * usedLen)) * 100 : 0;
  const overLen = fl > 0 && usedLen > fl;

  // Polygon-accurate overlaps
  const overlaps = useMemo(() => {
    const bad = new Set();
    const polys = insts.map(it => { const poly = instPolyAt(it); return { key: it.key, poly, bb: bbox(poly) }; });
    for (let i = 0; i < polys.length; i++) {
      const a = polys[i];
      if (a.bb.minX < -0.01 || a.bb.maxX > fw + 0.01) bad.add(a.key);
      for (let j = i + 1; j < polys.length; j++) {
        const b = polys[j];
        if (polysCollide(a.poly, b.poly, a.bb, b.bb)) { bad.add(a.key); bad.add(b.key); }
      }
    }
    return bad;
  }, [insts, fw]);

  const viewLen = Math.max(usedLen + 15, fl || 0, 40);
  const snapQ = (v, q) => Math.round(v / q) * q;
  const snap = (x, y) => [
    snapQ(x, snapRepeat && effRepX > 0 ? effRepX : 0.5),
    snapQ(y, snapRepeat && effRepY > 0 ? effRepY : 0.5),
  ];

  const tableDown = (e, pt) => {
    // polygon-accurate: interlocked slivers share bounding boxes, so bbox
    // hit-testing selected the wrong twin — outlines never lie
    for (let i = insts.length - 1; i >= 0; i--) {
      const it = insts[i];
      if (pointInPoly(pt, instPolyAt(it))) {
        setSel(it.key);
        if (!it.locked) setDrag({ key: it.key, offX: pt[0] - it.x, offY: pt[1] - it.y });
        return;
      }
    }
    setSel(null);
  };
  const tableMove = (e, pt) => {
    if (!drag) return;
    setInsts(ps => ps.map(it => {
      if (it.key !== drag.key) return it;
      const d = instDims(it);
      let [nx, ny] = snap(pt[0] - drag.offX, pt[1] - drag.offY);
      nx = Math.max(0, Math.min(nx, fw - d.w));
      ny = Math.max(0, ny);
      return { ...it, x: nx, y: ny };
    }));
  };
  const tableUp = () => setDrag(null);

  const [nestMethod, setNestMethod] = useState("efficient");
  const patchSel = (fn) => setInsts(ps => ps.map(it => it.key === sel ? fn(it) : it));
  const selInst = insts.find(i => i.key === sel);

  const rotBy = (d) => patchSel(it => ({ ...it, rot: ((it.rot + d) % 360 + 360) % 360 }));

  // effective grain lean on the fabric: mirroring flips the traced lean
  const gEffOf = (it) => (it.mir ? -(it.grainDeg || 0) : (it.grainDeg || 0));
  const isOffGrain = (it, extraRot) => {
    const m = (((it.rot + extraRot + gEffOf(it)) % 180) + 180) % 180;
    return m > 0.5 && m < 179.5;
  };
  const offGrainCount = useMemo(() => insts.filter(it => respectGrain && !it.rot90ok && isOffGrain(it, 0)).length, [insts, respectGrain]);
  const snapToGrain = () => patchSel(it => {
    // rotates the piece to the NEAREST on-grain angle (0 or 180) rather than
    // always 0 — preserves whichever way it's already facing when possible
    const g = gEffOf(it);
    const cur = ((it.rot % 360) + 360) % 360;
    const opt0 = (((-g) % 360) + 360) % 360, opt180 = (((180 - g) % 360) + 360) % 360;
    const d0 = Math.min(Math.abs(cur - opt0), 360 - Math.abs(cur - opt0));
    const d180 = Math.min(Math.abs(cur - opt180), 360 - Math.abs(cur - opt180));
    return { ...it, rot: d0 <= d180 ? opt0 : opt180 };
  });

  const shortLabel = (it) => {
    const m = it.label.match(/-(\d+)/);
    return (m ? "#" + parseInt(m[1]) : it.label.split(" ")[0]) + (it.mir ? "·m" : "");
  };

  const runArrange = (method) => {
    setBusy(true);
    setTimeout(() => {
      setInsts(ps => {
        const copy = ps.map(p => ({ ...p }));
        if (method === "efficient") nestPolygons(copy, fw, g, !respectGrain);
        else if (method === "balanced") nestPolygons(copy, fw, g, !respectGrain, groupedComparator(copy.filter(i => !i.locked)));
        else nestSymmetric(copy, fw, g);
        return copy;
      });
      setNestMethod(method);
      setBusy(false);
      setToast({
        efficient: "Efficient — tightest pack for minimum fabric length.",
        balanced: "Balanced — nested tight, but grouped by piece type for a clearer layout.",
        symmetrical: "Symmetrical — centered rows, one piece type per row, easiest to eyeball-check.",
      }[method]);
    }, 30);
  };

  /* ---- save / load markers ---- */
  const saveMarker = async () => {
    const name = markerName.trim() || `${setName || "Marker"} — ${new Date().toLocaleDateString()}`;
    // Saving twice under one name used to make two entries that were
    // indistinguishable in the list — same label, same set, only the
    // timestamp differing, and no way to tell which was the one you meant.
    // Ask instead of silently doing either thing: replacing an earlier
    // marker and keeping a second copy are both reasonable intents.
    const clash = savedMarkers.find(m => (m.name || "").trim().toLowerCase() === name.toLowerCase());
    let replaceId = null, finalName = name;
    if (clash) {
      const replace = window.confirm(
        `A marker named "${name}" already exists (saved ${new Date(clash.savedAt).toLocaleString()}).\n\n` +
        `OK — replace it.\nCancel — keep both; this one is saved as "${name} (2)".`
      );
      if (replace) replaceId = clash.id;
      else {
        // Find the next free suffix rather than always "(2)", which would
        // itself clash on the third save.
        let n = 2;
        const taken = new Set(savedMarkers.map(m => (m.name || "").trim().toLowerCase()));
        while (taken.has(`${name} (${n})`.toLowerCase())) n++;
        finalName = `${name} (${n})`;
      }
    }
    const id = replaceId || ("m" + Date.now().toString(36));
    const rec = {
      id, name: finalName, setName, selectedSets, fabricW, fabricL, gap, respectGrain, repX, repY, fabricImg, fabricOpacity, fabricId, divisions, orderId, dbGarmentId,
      insts, usedLen: +usedLen.toFixed(1), efficiency: +efficiency.toFixed(1),
      savedAt: new Date().toISOString(),
    };
    try {
      await sSet("marker:" + id, rec);
      // dbGarmentId and patternIds go in the SUMMARY, not just the full
      // record: answering "which markers use this garment" from the list
      // alone avoids loading every marker file to find out.
      const summary = {
        id, name: finalName, setName, usedLen: rec.usedLen, efficiency: rec.efficiency, savedAt: rec.savedAt,
        dbGarmentId: dbGarmentId || "",
        patternIds: [...new Set(insts.map(it => it.patternId).filter(Boolean))],
      };
      const list = replaceId
        ? savedMarkers.map(m => m.id === replaceId ? summary : m)
        : [summary, ...savedMarkers];
      await sSet("marker-list", list);
      setSavedMarkers(list);
      sSet("db-lastEditAt", Date.now()).catch(() => { }); // a saved marker is unpushed work — light the ☁ dot
      // Backbone hook: a marker saved for a linked garment records the EXACT
      // fabric need on that garment — the database's metre figures stop being
      // ~72% estimates. Forward-only data, non-fatal on failure.
      if (dbGarmentId) {
        try {
          const ents = (await sGet("db-entries")) || [];
          if (ents.some(en => en.id === dbGarmentId)) {
            // markerId is a single field, so a second marker for the same
            // garment used to silently replace the first — and since it was
            // last-write-wins, the figure the database quoted was simply
            // whichever nest was saved most recently, not the one you would
            // actually cut. Prefer the most efficient marker instead, which
            // is the one worth quoting fabric from, and record how many
            // exist so the number can be shown as a choice rather than a
            // fact. An explicit replace still wins outright.
            const mine = list.filter(m => m.dbGarmentId === dbGarmentId);
            const best = mine.reduce((a, b) => (b.efficiency > (a?.efficiency ?? -1) ? b : a), null) || summary;
            await sSet("db-entries", ents.map(en => en.id === dbGarmentId
              ? { ...en, markerId: best.id, markerLenCm: best.usedLen, markerEfficiency: best.efficiency, markerCount: mine.length }
              : en));
          }
        } catch { }
      }
      justSaved.current = true;
      onDirty && onDirty(null);
      setToast(replaceId
        ? `Marker replaced — "${finalName}".`
        : `Marker saved — "${finalName}".${finalName !== name ? " Kept the existing one under its own name." : ""}`);
    } catch (e) { setToast("Could not save marker: " + e.message); }
  };

  const openMarker = async (id) => {
    const rec = await sGet("marker:" + id);
    if (!rec) { setToast("Marker data missing."); return; }
    setSelectedSets(rec.selectedSets || (rec.setName ? rec.setName.split(" + ") : [])); setFabricW(rec.fabricW); setFabricL(rec.fabricL);
    setGap(rec.gap); setRespectGrain(rec.respectGrain); setRepX(rec.repX); setRepY(rec.repY);
    setFabricImg(rec.fabricImg || null);
    setFabricOpacity(rec.fabricOpacity ?? 0.9);
    setFabricId(rec.fabricId || "");
    setDivisions(rec.divisions || []);
    setOrderId(rec.orderId || "");
    setDbGarmentId(rec.dbGarmentId || "");
    setShowAdvanced(!!(rec.fabricId || rec.repX || rec.repY || rec.fabricImg || (rec.gap && rec.gap !== "0.5")));
    setShowManualSets(!rec.dbGarmentId && (rec.selectedSets || []).length > 0);
    skipInstsEffect.current = true; justSaved.current = true;
    setInsts(rec.insts); setMarkerName(rec.name); setSel(null); setPhase("table");
  };

  const deleteMarker = async (id) => {
    await sDel("marker:" + id);
    const list = savedMarkers.filter(m => m.id !== id);
    await sSet("marker-list", list).catch(() => { });
    setSavedMarkers(list);
  };

  /* ---- exports ---- */
  const markerInner = () => {
    let s = `<rect x="0" y="0" width="${fw}" height="${usedLen.toFixed(1)}" fill="none" stroke="#000" stroke-width="0.08"/>`;
    for (const it of insts) {
      const pts = instPolyAt(it);
      s += `<path d="${outlineToSvgPath(pts)}" fill="none" stroke="#000" stroke-width="0.06"/>`;
      const b = bbox(pts);
      {
        const th = (it.rot + (it.mir ? -(it.grainDeg || 0) : (it.grainDeg || 0))) * Math.PI / 180;
        const gdx = -Math.sin(th), gdy = Math.cos(th);
        const gcx = (b.minX + b.maxX) / 2, gcy = (b.minY + b.maxY) / 2;
        const gL = Math.min(b.maxX - b.minX, b.maxY - b.minY) * 0.32;
        s += `<line x1="${(gcx - gdx * gL).toFixed(1)}" y1="${(gcy - gdy * gL).toFixed(1)}" x2="${(gcx + gdx * gL).toFixed(1)}" y2="${(gcy + gdy * gL).toFixed(1)}" stroke="#000" stroke-width="0.04" stroke-dasharray="1 0.6"/>`;
      }
      s += `<text x="${((b.minX + b.maxX) / 2).toFixed(1)}" y="${((b.minY + b.maxY) / 2).toFixed(1)}" text-anchor="middle" font-size="1.6" font-family="monospace">${it.label}</text>`;
    }
    return s;
  };
  const exportSVG = () => {
    downloadBlob("marker.svg", "image/svg+xml", buildTrueSizeSVG(fw, usedLen + 1, markerInner(), `Marker — ${setName || "pieces"} — ${fw}cm fabric`));
    setToast("SVG downloaded — 1 unit = 1 cm, plot at 100%.");
  };
  const exportPrint = (pg) => {
    downloadBlob(`marker-print-${pg.toLowerCase()}.html`, "text/html",
      buildTiledPrintHTML(fw, usedLen + 1, markerInner(), `Marker — ${setName || "pieces"}`, pg));
    setToast(`Tiled ${pg} pages downloaded — open the file and print at 100%.`);
  };

  // One-page handout: the whole cutting table scaled to fit a single sheet.
  const buildLayoutSheetHTML = (pg) => {
    const PAGES = { A4: { pw: 19.0, ph: 27.7, css: "A4" }, A3: { pw: 27.7, ph: 40.0, css: "A3" } };
    const { pw, ph, css } = PAGES[pg];
    const headH = 3.2;
    const drawLen = Math.max(usedLen + 2, 10);
    const scale = Math.min(pw / fw, (ph - headH) / drawLen);
    const ratio = (1 / scale).toFixed(1);
    const sw = (v) => (v / scale).toFixed(3);
    let inner = `<g transform="translate(0 ${headH}) scale(${scale})">`;
    inner += `<rect x="0" y="0" width="${fw}" height="${usedLen.toFixed(1)}" fill="none" stroke="#000" stroke-width="${sw(0.05)}"/>`;
    if (effRepX > 0) for (let x = effRepX; x < fw; x += effRepX) inner += `<line x1="${x.toFixed(1)}" y1="0" x2="${x.toFixed(1)}" y2="${usedLen.toFixed(1)}" stroke="#c9c9c9" stroke-width="${sw(0.02)}"/>`;
    if (effRepY > 0) for (let y = effRepY; y < usedLen; y += effRepY) inner += `<line x1="0" y1="${y.toFixed(1)}" x2="${fw}" y2="${y.toFixed(1)}" stroke="#c9c9c9" stroke-width="${sw(0.02)}"/>`;
    for (const it of insts) {
      const pts = instPolyAt(it);
      inner += `<path d="${outlineToSvgPath(pts)}" fill="rgba(0,0,0,0.04)" stroke="#000" stroke-width="${sw(0.05)}"/>`;
      const b = bbox(pts);
      {
        const th = (it.rot + (it.mir ? -(it.grainDeg || 0) : (it.grainDeg || 0))) * Math.PI / 180;
        const gdx = -Math.sin(th), gdy = Math.cos(th);
        const gcx = (b.minX + b.maxX) / 2, gcy = (b.minY + b.maxY) / 2;
        const gL = Math.min(b.maxX - b.minX, b.maxY - b.minY) * 0.32;
        inner += `<line x1="${(gcx - gdx * gL).toFixed(1)}" y1="${(gcy - gdy * gL).toFixed(1)}" x2="${(gcx + gdx * gL).toFixed(1)}" y2="${(gcy + gdy * gL).toFixed(1)}" stroke="#666" stroke-width="${sw(0.03)}" stroke-dasharray="${sw(0.5)} ${sw(0.3)}"/>`;
      }
      const fs = Math.min(2.6, Math.max(1.0, (b.maxX - b.minX) / 7));
      inner += `<text x="${((b.minX + b.maxX) / 2).toFixed(1)}" y="${((b.minY + b.maxY) / 2).toFixed(1)}" text-anchor="middle" font-size="${fs.toFixed(2)}" font-family="monospace">${it.label}</text>`;
    }
    inner += `</g>`;
    const head = `<text x="0" y="0.8" font-size="0.6" font-family="sans-serif" font-weight="bold">Marker — ${setName || "all pieces"}</text>
<text x="0" y="1.6" font-size="0.4" font-family="sans-serif">Fabric ${fw} cm wide × ${usedLen.toFixed(1)} cm used · ${insts.length} pieces · efficiency ${efficiency.toFixed(1)}% · ${new Date().toLocaleDateString()}</text>
<text x="0" y="2.35" font-size="0.42" font-family="sans-serif" font-weight="bold">Scale 1:${ratio} — layout reference only, NOT for cutting. Content ends at ${usedLen.toFixed(1)} cm — everything after is offcut.${effRepX > 0 ? ` Grey grid = print repeat ${effRepX}${effRepY > 0 ? " × " + (+effRepY.toFixed(1)) : ""} cm.` : ""}</text>`;
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>Marker layout — ${pg}</title>
<style>@page{size:${css};margin:10mm} body{margin:0} svg{display:block}</style></head><body>
<svg width="${pw}cm" height="${ph}cm" viewBox="0 0 ${pw} ${ph}">${head}${inner}</svg>
<script>window.onload=()=>setTimeout(()=>window.print(),300)</script></body></html>`;
    return { html, ratio };
  };

  const exportLayoutSheet = (pg) => {
    const { html, ratio } = buildLayoutSheetHTML(pg);
    downloadBlob(`marker-layout-${pg.toLowerCase()}.html`, "text/html", html);
    setToast(`One-page ${pg} layout sheet downloaded — scaled 1:${ratio}, for marking and handing out.`);
  };

  const sendMarkerToDrive = async () => {
    if (!driveCfg?.clientId) { setToast("Add your Google Client ID first: Library → Settings, sync & backup."); return; }
    setToast("Uploading marker to Google Drive…");
    try {
      const nm = (markerName || setName || "marker").trim() || "marker";
      await driveUpload(driveCfg.clientId, driveCfg.folderId, nm + " — marker.svg", "image/svg+xml",
        buildTrueSizeSVG(fw, usedLen + 1, markerInner(), nm));
      const { html } = buildLayoutSheetHTML("A4");
      await driveUpload(driveCfg.clientId, driveCfg.folderId, nm + " — layout sheet.html", "text/html", html);
      setToast("Marker uploaded to Drive ✓ (true-size SVG + layout sheet).");
    } catch (e) { setToast("Drive: " + (e.message || "upload failed")); }
  };

  /* ---- render ---- */
  if (phase === "setup") return (
    <div className="grid gap-4">
      <div>
        <button onClick={onBack} style={{ fontFamily: MONO, fontSize: 12, color: C.blue, background: "none", border: "none", cursor: "pointer", padding: 0 }}>← Library</button>
        <h2 style={{ fontFamily: FONT, fontWeight: 700, fontSize: 22, color: C.ink }}>Marker studio</h2>
        <div style={{ fontFamily: FONT, fontSize: 13, color: C.inkSoft }}>Nests captured pattern pieces onto fabric for cutting. Pick the garment below — its linked patterns and fabric order load automatically.</div>
      </div>

      {savedMarkers.length > 0 && (
        <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 14, padding: 16 }}>
          <div style={{ fontFamily: MONO, fontSize: 11, letterSpacing: "0.1em", textTransform: "uppercase", color: C.inkSoft, marginBottom: 8 }}>Saved markers</div>
          <div className="grid gap-2">
            {savedMarkers.map(m => (
              <div key={m.id} className="flex items-center gap-3 flex-wrap">
                <div style={{ fontFamily: FONT, fontSize: 14, color: C.ink, flex: 1, minWidth: 160 }}>
                  {m.name}<span style={{ color: C.inkSoft }}> · {m.usedLen} cm · {m.efficiency}%</span>
                </div>
                <Btn kind="ghost" small onClick={() => openMarker(m.id)}>Open</Btn>
                <Btn kind="danger" small onClick={() => deleteMarker(m.id)}>Delete</Btn>
              </div>
            ))}
          </div>
        </div>
      )}

      <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 14, padding: 20 }} className="grid gap-3">
        <div style={{ fontFamily: MONO, fontSize: 11, letterSpacing: "0.1em", textTransform: "uppercase", color: C.inkSoft }}>Making a marker for…</div>
        <Field label="For garment (Database) — names the marker and picks its pattern sets">
          <select style={inputStyle} value={dbGarmentId} onChange={e => {
            const gid = e.target.value; setDbGarmentId(gid);
            const g = dbGarments.find(x => x.id === gid);
            if (!g) return;
            setMarkerName(`#${g.serial || "?"} ${g.name || ""} — marker`.trim());
            const linked = index.filter(p => p.dbGarmentId === gid);
            if (linked.length) {
              setToast(`${linked.length} piece${linked.length !== 1 ? "s" : ""} linked to #${g.serial} — ready below.`);
            } else {
              setToast(`No patterns are linked to #${g.serial} yet — link them from the pattern's page in Library, or pick sets manually below.`);
            }
          }}>
            <option value="">— none (name the marker yourself) —</option>
            {dbGarments.map(g => <option key={g.id} value={g.id}>#{g.serial} {g.name || "unnamed"}{g.setNo ? ` (set ${g.setNo})` : ""}</option>)}
          </select>
        </Field>
        
        {dbGarmentId && (() => {
          const g = dbGarments.find(x => x.id === dbGarmentId);
          return (
            <div className="flex items-center gap-3 flex-wrap" style={{ fontFamily: FONT, fontSize: 13, color: C.ink, background: C.sunken, border: `1px solid ${C.border}`, borderRadius: 10, padding: "8px 12px" }}>
              <span>#{g?.serial} <b>{g?.name || "unnamed"}</b></span>
              <span style={{ color: linkedPieces.length ? C.blue : C.inkSoft }}>· {linkedPieces.length ? `${linkedPieces.length} pattern piece${linkedPieces.length !== 1 ? "s" : ""} linked` : "no patterns linked yet"}</span>
              <span style={{ color: orderId ? C.blue : C.inkSoft }}>· {orderId ? `ORD-${dbOrders.find(o => o.id === orderId)?.serial} linked` : "no fabric order linked"}</span>
            </div>
          );
        })()}
        {!dbGarmentId && (
          showManualSets ? (
            <>
              <Field label="Pattern sets (tick to combine several garments — blank = all)">
          {sets.length === 0 ? (
            <div style={{ fontFamily: FONT, fontSize: 13, color: C.inkSoft }}>No named sets yet.</div>
          ) : (
            <div className="flex flex-wrap gap-3">
              {sets.map(s => (
                <label key={s} className="flex items-center gap-1.5" style={{ fontFamily: FONT, fontSize: 13, color: C.ink }}>
                  <input type="checkbox" checked={selectedSets.includes(s)}
                    onChange={e => setSelectedSets(prev => e.target.checked ? [...prev, s] : prev.filter(x => x !== s))} />
                  {s}
                </label>
              ))}
            </div>
          )}
        </Field>
        
              <button onClick={() => { setShowManualSets(false); setSelectedSets([]); }} style={{ fontFamily: FONT, fontSize: 12, color: C.inkSoft, background: "none", border: "none", cursor: "pointer", padding: 0, width: "fit-content" }}>— link a garment instead</button>
            </>
          ) : (
            <button onClick={() => setShowManualSets(true)} style={{ fontFamily: FONT, fontSize: 13, color: C.blue, background: "none", border: "none", cursor: "pointer", padding: 0, width: "fit-content" }}>— or pick pattern sets manually (no garment link)</button>
          )
        )}

        <div className="grid gap-4 sm:grid-cols-2" style={{ marginTop: 4 }}>
          <Field label={`Fabric width (${unitLabel(unit)})`}>
          <LenInput unit={unit} cm={fabricW} onCm={setFabricW} />
        </Field>
        
          <Field label={`Fabric length (${unitLabel(unit)}, optional)`}>
          <LenInput unit={unit} cm={fabricL} onCm={setFabricL} placeholder="blank = unlimited" />
        </Field>
        
        </div>

        <label className="flex items-center gap-2 sm:col-span-3" style={{ fontFamily: FONT, fontSize: 14, color: C.ink }}>
          <input type="checkbox" checked={respectGrain} onChange={e => setRespectGrain(e.target.checked)} />
          Respect grain — pieces rotate 0°/180° only, except pieces you mark “↻90 ok” in the list below (they may also lie across the fabric). Grain is the lengthwise thread direction (parallel to the selvedge); garments hang and stretch correctly only when pieces stay aligned to it. Uncheck to ignore grain for everything.
        </label>

      </div>

      <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 14, padding: showAdvanced ? 20 : "12px 20px" }}>
        <button onClick={() => setShowAdvanced(v => !v)} style={{ fontFamily: FONT, fontWeight: 600, fontSize: 13, color: C.ink, background: "none", border: "none", cursor: "pointer", padding: 0, display: "flex", alignItems: "center", gap: 6 }}>
          <span style={{ color: C.inkSoft }}>{showAdvanced ? "▾" : "▸"}</span> Advanced — fabric library, order override, gap, print repeat, fabric photo
        </button>
        {showAdvanced && (
          <div className="grid gap-4 sm:grid-cols-3" style={{ marginTop: 16 }}>
            <Field label="Fabric (from library)">
          <select style={inputStyle} value={fabricId} onChange={e => pickFabric(e.target.value)}>
            <option value="">Custom / manual</option>
            {fabrics.map(f => <option key={f.id} value={f.id}>{f.name} — {f.widthCm} cm</option>)}
          </select>
        </Field>
        
            <Field label="Fabric order (weave run — loads width, length & weft divisions)">
          <select style={inputStyle} value={orderId} onChange={e => {
            const oid = e.target.value; setOrderId(oid);
            const o = dbOrders.find(x => x.id === oid);
            if (!o) { setDivisions([]); return; }
            if (o.widthCm) setFabricW(String(o.widthCm));
            if (o.totalM) setFabricL(String((parseFloat(o.totalM) || 0) * 100));
            setDivisions((o.segments || []).map(sg => ({
              atCm: (parseFloat(sg.toM) || 0) * 100,
              fromCm: (parseFloat(sg.fromM) || 0) * 100,
              label: `end of ${sg.name} — weft change`,
              color: sg.weft?.[0]?.color || null,
            })));
            setToast(`ORD-${o.serial} loaded — ${(o.segments || []).length} segment${(o.segments || []).length !== 1 ? "s" : ""} will show as division lines on the table.`);
          }}>
            <option value="">— none —</option>
            {dbOrders.map(o => <option key={o.id} value={o.id}>ORD-{o.serial} · {o.name || o.vendor || ""} · {o.totalM} m</option>)}
          </select>
        </Field>
        
            <Field label={`Gap between pieces (${unitLabel(unit)})`}>
          <LenInput unit={unit} cm={gap} onCm={setGap} />
        </Field>
        
            <Field label={`Print repeat X (${unitLabel(unit)}, optional)`}>
          <LenInput unit={unit} cm={repX} onCm={setRepX} placeholder="for stripes / motifs" />
        </Field>
        
            <Field label={`Print repeat Y (${unitLabel(unit)}, optional)`}>
          <LenInput unit={unit} cm={repY} onCm={setRepY} />
        </Field>
        
            <Field label="Fabric photo (optional)">
          <div className="flex items-center gap-2 flex-wrap">
            <input ref={fabricCamRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={e => { handleFabricPhoto(e.target.files?.[0]); e.target.value = ""; }} />
            <input ref={fabricFileRef} type="file" accept="image/*" className="hidden" onChange={e => { handleFabricPhoto(e.target.files?.[0]); e.target.value = ""; }} />
            <Btn kind="ghost" small onClick={() => fabricCamRef.current?.click()}>📷</Btn>
            <Btn kind="ghost" small onClick={() => fabricFileRef.current?.click()}>🖼 {fabricImg ? "Replace" : "Upload"}</Btn>
            {fabricImg && <Btn kind="ghost" small onClick={() => setFabricImg(null)}>Remove</Btn>}
          </div>
        </Field>
        <div className="sm:col-span-3" style={{ fontFamily: FONT, fontSize: 12, color: C.inkSoft }}>
          Fabric photo: shoot one repeat of the print (straight-on) and enter the real width it covers as Print repeat X — Y derives from the photo if left blank. It tiles across the cutting table so you place pieces on the actual motif. Visual aid only; cutting geometry stays exact.
        </div>
        
            <div className="sm:col-span-3" style={{ fontFamily: FONT, fontSize: 12, color: C.inkSoft }}>
              Fabric photo: shoot one repeat of the print (straight-on) and enter the real width it covers as Print repeat X — Y derives from the photo if left blank. It tiles across the cutting table so you place pieces on the actual motif. Visual aid only; cutting geometry stays exact.
            </div>
          </div>
        )}
      </div>

      <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 14, padding: 20 }}>
        <div style={{ fontFamily: MONO, fontSize: 11, letterSpacing: "0.1em", textTransform: "uppercase", color: C.inkSoft, marginBottom: 12 }}>Pieces & quantities</div>
        {candidates.length === 0 ? (
          <div style={{ fontFamily: FONT, fontSize: 14, color: C.inkSoft }}>No pieces in this selection yet — capture some patterns first.</div>
        ) : (
          <div className="grid gap-2">
            {candidates.map(p => (
              <div key={p.id} className="flex items-center gap-3 flex-wrap">
                <div className="flex items-center gap-1" style={{ width: 92 }}>
                  {p.status && <span style={{ fontSize: 9, color: p.status === "verified" ? "#2C7A4B" : C.gold }}>●</span>}
                  <span style={{ fontFamily: MONO, fontSize: 12, color: C.blue }}>{p.code || "—"}</span>
                </div>
                <div style={{ fontFamily: FONT, fontSize: 14, color: C.ink, flex: 1, minWidth: 140 }}>
                  {p.name}<span style={{ color: C.inkSoft }}> · {fmtUnit(p.widthCm, unit)}×{fmtUnit(p.heightCm, unit)} {unitLabel(unit)}{p.mirror ? " · mirrored pairs" : ""}</span>
                </div>
                <input style={{ ...inputStyle, width: 70 }} inputMode="numeric" value={qty[p.id] ?? ""}
                  onChange={e => setQty({ ...qty, [p.id]: e.target.value })} />
                {respectGrain && (
                  <label title="Allow this piece to lie across the fabric (90/270). Use for gores, facings, bindings — pieces where cross-grain drape is acceptable." className="flex items-center gap-1" style={{ fontFamily: FONT, fontSize: 12, color: grainOk[p.id] ? "#B08015" : C.inkSoft }}>
                    <input type="checkbox" checked={!!grainOk[p.id]} onChange={() => toggleGrainOk(p.id)} />
                    ↻90 ok
                  </label>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="flex justify-end">
        <Btn kind="blue" onClick={openTable} disabled={candidates.length === 0 || busy}>{busy ? "Nesting…" : "Open cutting table →"}</Btn>
      </div>
      {toast && <div style={{ fontFamily: FONT, fontSize: 13, color: C.blue }}>{toast}</div>}
    </div>
  );

  return (
    <div className="grid gap-3">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <button onClick={() => setPhase("setup")} style={{ fontFamily: MONO, fontSize: 12, color: C.blue, background: "none", border: "none", cursor: "pointer", padding: 0 }}>← Setup</button>
          <h2 style={{ fontFamily: FONT, fontWeight: 700, fontSize: 20, color: C.ink }}>Cutting table — {setName || "all pieces"}</h2>
        </div>
        <div className="flex gap-2 flex-wrap">
          <div className="flex gap-1" style={{ background: C.sunken, border: `1px solid ${C.border}`, borderRadius: 10, padding: 3 }}>
            {[["efficient", "Efficient"], ["balanced", "Balanced"], ["symmetrical", "Symmetrical"]].map(([m, label]) => (
              <button key={m} onClick={() => runArrange(m)} disabled={busy}
                style={{
                  fontFamily: FONT, fontWeight: 600, fontSize: 12, padding: "6px 11px", borderRadius: 7, cursor: busy ? "default" : "pointer", border: "none",
                  background: nestMethod === m ? C.gold : "transparent", color: nestMethod === m ? C.ink : C.inkSoft, opacity: busy ? 0.5 : 1,
                }}>{label}</button>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        <Stat label="Fabric width" value={fmtUnit(fw, unit)} unit={unitLabel(unit)} />
        <Stat label="Length used" value={fmtUnit(usedLen, unit)} unit={unitLabel(unit)} warn={overLen} />
        <Stat label="Efficiency" value={efficiency.toFixed(1)} unit="%" accent />
        <Stat label="Waste" value={usedLen > 0 ? (100 - efficiency).toFixed(1) : "—"} unit="%" />
        <Stat label="Pieces placed" value={insts.length} unit="" />
        <Stat label="Overlaps" value={overlaps.size ? overlaps.size : "none"} unit="" warn={overlaps.size > 0} />
        <Stat label="Off-grain" value={offGrainCount || "none"} unit="" warn={offGrainCount > 0} />
      </div>
      {overLen && <div style={{ fontFamily: FONT, fontSize: 13, color: C.mark }}>Layout exceeds your fabric length of {fmtUnit(fl, unit)} {unitLabel(unit)} — rearrange or reduce quantities.</div>}
      <Sect label="Fabric & divisions"
        summary={`${fabricImg ? (showFabric ? "photo on" : "photo off") + " · " : ""}${divisions.length} division${divisions.length !== 1 ? "s" : ""}${snapRepeat && (effRepX || effRepY) ? " · repeat snap on" : ""}`}>
      <div className="flex items-center gap-4 flex-wrap">
        {(effRepX > 0 || effRepY > 0) && (
          <label className="flex items-center gap-2" style={{ fontFamily: FONT, fontSize: 13, color: C.ink }}>
            <input type="checkbox" checked={snapRepeat} onChange={e => setSnapRepeat(e.target.checked)} />
            Snap to print repeat ({effRepX > 0 ? effRepX : "—"} × {effRepY > 0 ? +effRepY.toFixed(1) : "—"} cm) — pieces lock onto motif boundaries
          </label>
        )}
        {fabricImg && (
          <label className="flex items-center gap-2" style={{ fontFamily: FONT, fontSize: 13, color: C.ink }}>
            <input type="checkbox" checked={showFabric} onChange={e => setShowFabric(e.target.checked)} />
            Show fabric photo
          </label>
        )}
        <label className="flex items-center gap-2" style={{ fontFamily: FONT, fontSize: 13, color: C.ink }}>
          <input type="checkbox" checked={showLabels} onChange={e => setShowLabels(e.target.checked)} />
          Labels
        </label>
        <label className="flex items-center gap-2" style={{ fontFamily: FONT, fontSize: 13, color: C.ink }} title="Faint vertical lines every 10 cm — a straight reference to check every piece's grain arrow against at a glance">
          <input type="checkbox" checked={showGrainGuides} onChange={e => setShowGrainGuides(e.target.checked)} />
          Grain guides
        </label>
        {fabricImg && showFabric && (
          <label className="flex items-center gap-2" style={{ fontFamily: FONT, fontSize: 13, color: C.ink }}>
            Fabric opacity
            <input type="range" min="0.2" max="1" step="0.05" value={fabricOpacity} onChange={e => setFabricOpacity(parseFloat(e.target.value))} />
          </label>
        )}
      </div>
      {assumedRep && showFabric && (
        <div style={{ fontFamily: FONT, fontSize: 12, color: C.mark }}>
          Fabric photo is shown at an ASSUMED scale — enter Print repeat X in Setup (the real width, in cm, that one photo covers) for true scale and repeat snapping.
        </div>
      )}

      <div style={{ fontFamily: FONT, fontSize: 13, color: C.inkSoft }}>
        Tap a piece to select · drag to move (snaps to {snapRepeat && (effRepX || effRepY) ? "the print repeat" : "0.5 cm"}) · pieces glow red only when their actual outlines touch · <b style={{ color: "#B08015" }}>amber outline = piece crosses a weft-change line</b> · drag empty fabric to pan when zoomed.
      </div>
      <div className="flex items-center gap-2 flex-wrap" style={{ fontFamily: FONT, fontSize: 12, color: C.inkSoft }}>
        <span style={{ fontFamily: MONO, fontSize: 11, letterSpacing: "0.06em", textTransform: "uppercase" }}>Weft divisions</span>
        {divisions.map((d, di) => (
          <span key={di} className="flex items-center gap-1" style={{ background: C.sunken, border: `1px solid ${C.border}`, borderRadius: 8, padding: "3px 8px" }}>
            <span style={{ fontFamily: MONO, fontSize: 11, color: C.ink }}>{(d.atCm / 100).toFixed(1)} m</span>
            <button onClick={() => setDivisions(ds => ds.filter((_, j) => j !== di))} style={{ background: "none", border: "none", color: C.mark, cursor: "pointer" }}>✕</button>
          </span>
        ))}
        <Btn kind="ghost" small onClick={() => {
          const v2 = prompt("New weft-change at how many metres from the start?");
          const m2 = parseFloat(v2);
          if (!isNaN(m2) && m2 > 0) setDivisions(ds => [...ds, { atCm: m2 * 100, label: "weft change", color: null, fromCm: ds.length ? ds[ds.length - 1].atCm : 0 }].sort((a, b) => a.atCm - b.atCm));
        }}>+ division</Btn>
      </div>
      </Sect>

      <Sect label="Export" summary="Drive · layout sheets · SVG · true-size tiles">
        <div className="flex items-center gap-2 flex-wrap">
          <Btn kind="ghost" small onClick={sendMarkerToDrive}>→ Drive</Btn>
          <Btn kind="ghost" small onClick={() => exportLayoutSheet("A4")}>Layout sheet A4</Btn>
          <Btn kind="ghost" small onClick={() => exportLayoutSheet("A3")}>Layout sheet A3</Btn>
          <Btn kind="ghost" small onClick={exportSVG}>SVG (true size)</Btn>
          <Btn kind="ghost" small onClick={() => exportPrint("A4")}>True-size tiles A4</Btn>
          <Btn kind="ghost" small onClick={() => exportPrint("A3")}>True-size tiles A3</Btn>
        </div>
      </Sect>
      {multiSet && (
        <div className="flex items-center gap-4 flex-wrap" style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 10, padding: "8px 12px" }}>
          {Object.entries(setColors).map(([label, color]) => (
            <div key={label} className="flex items-center gap-2">
              <span style={{ width: 12, height: 12, borderRadius: 3, background: color, display: "inline-block" }} />
              <span style={{ fontFamily: FONT, fontSize: 12, color: C.ink }}>{label}</span>
            </div>
          ))}
        </div>
      )}

      <div className="flex gap-2 items-start">
        <div style={{ position: "sticky", top: 8, display: "flex", flexDirection: "column", gap: 6, background: C.panel, border: `1px solid ${C.border}`, borderRadius: 12, padding: 8, width: 104, flexShrink: 0, zIndex: 5 }}>
          <Btn kind={fitAll ? "blue" : "ghost"} small onClick={() => setFitAll(f => !f)}>⛶ Fit all</Btn>
          <div style={{ height: 1, background: C.border }} />
          {selInst ? (
            <>
              <div style={{ fontFamily: MONO, fontSize: 10, color: C.ink, lineHeight: 1.3, wordBreak: "break-word" }}>{selInst.label}</div>
              <Btn kind="ghost" small onClick={() => rotBy(90)}>↻ 90°</Btn>
              {respectGrain && !selInst.rot90ok && isOffGrain(selInst, 90) && (
                <div style={{ fontFamily: FONT, fontSize: 9, color: "#B08015", marginTop: -4 }}>next 90° = off-grain</div>
              )}
              <Btn kind="ghost" small onClick={() => rotBy(180)}>↻ 180°</Btn>
              {respectGrain && isOffGrain(selInst, 0) && (
                <Btn kind="gold" small onClick={snapToGrain} title="Rotate to the nearest on-grain angle — a fast fix after nudging a piece by hand">📐 Snap to grain</Btn>
              )}
              <div className="flex gap-1">
                <Btn kind="ghost" small onClick={() => rotBy(-5)}>−5°</Btn>
                <Btn kind="ghost" small onClick={() => rotBy(5)}>+5°</Btn>
              </div>
              <input value={String(selInst.rot)} inputMode="decimal" title="Exact angle in degrees"
                onChange={e => { const v = parseFloat(e.target.value); if (!isNaN(v)) patchSel(it => ({ ...it, rot: ((v % 360) + 360) % 360 })); }}
                style={{ ...inputStyle, width: "100%", padding: "5px 6px", fontSize: 12 }} />
              <Btn kind="ghost" small onClick={() => patchSel(it => ({ ...it, mir: !it.mir }))}>Flip</Btn>
              <Btn kind={selInst.locked ? "blue" : "ghost"} small onClick={() => patchSel(it => ({ ...it, locked: !it.locked }))}>{selInst.locked ? "🔒 Locked" : "Lock"}</Btn>
              <div style={{ fontFamily: MONO, fontSize: 9, color: C.inkSoft }}>({fmtUnit(selInst.x, unit)}, {fmtUnit(selInst.y, unit)}) {unitLabel(unit)} · {selInst.rot}°{selInst.mir ? " · flip" : ""}</div>
            </>
          ) : (
            <div style={{ fontFamily: FONT, fontSize: 11, color: C.inkSoft }}>Tap a piece — its tools appear here.</div>
          )}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={fitAll ? { maxWidth: `${Math.max(20, (fw / Math.max(1, viewLen)) * 66).toFixed(1)}vh`, margin: "0 auto" } : undefined}>
      <Stage imgW={fw} imgH={viewLen} pxPerCm={1} cursor="grab" bg={C.mat}
        onPointerDown={tableDown} onPointerMove={tableMove} onPointerUp={tableUp}
        hitTest={(pt) => insts.some(it => pointInPoly(pt, instPolyAt(it)))}>
        <rect x={0} y={0} width={fw} height={fl > 0 ? Math.min(fl, viewLen) : viewLen} fill={C.fabric} opacity="0.55" />
        {showFabric && fabricImg && tileW > 0 && tileH > 0 && (
          <>
            <defs>
              <pattern id="fabpat" x="0" y="0" width={tileW} height={tileH} patternUnits="userSpaceOnUse">
                <image href={fabricImg.url} x="0" y="0" width={tileW} height={tileH} preserveAspectRatio="none" />
              </pattern>
            </defs>
            <rect x={0} y={0} width={fw} height={fl > 0 ? Math.min(fl, viewLen) : viewLen} fill="url(#fabpat)" opacity={fabricOpacity} />
          </>
        )}
        {fl > 0 && <line x1={0} y1={fl} x2={fw} y2={fl} stroke={C.mark} strokeWidth={0.25} strokeDasharray="2 1" />}
        {showGrainGuides && Array.from({ length: Math.floor(fw / 10) + 1 }, (_, i) => (
          <line key={"gg" + i} x1={i * 10} y1={0} x2={i * 10} y2={viewLen} stroke="rgba(255,255,255,0.28)" strokeWidth={0.06} strokeDasharray="0.4 0.6" />
        ))}
        {effRepX > 0 && Array.from({ length: Math.floor(fw / effRepX) + 1 }, (_, i) => (
          <line key={"rx" + i} x1={i * effRepX} y1={0} x2={i * effRepX} y2={viewLen} stroke={C.gold} strokeWidth={0.12} opacity="0.7" />
        ))}
        {effRepY > 0 && Array.from({ length: Math.floor(viewLen / effRepY) + 1 }, (_, i) => (
          <line key={"ry" + i} x1={0} y1={i * effRepY} x2={fw} y2={i * effRepY} stroke={C.gold} strokeWidth={0.12} opacity="0.7" />
        ))}
        {divisions.map((d, di) => (
          <g key={"div" + di}>
            {d.color && <rect x={0} y={d.fromCm ?? 0} width={fw} height={Math.max(0, Math.min(d.atCm, viewLen) - (d.fromCm ?? 0))} fill={d.color} opacity="0.07" />}
            <line x1={0} y1={d.atCm} x2={fw} y2={d.atCm} stroke="#D9A441" strokeWidth={0.5} strokeDasharray="3 2" />
            <text x={2} y={d.atCm - 1.8} fontSize={3.4} fill="#B08015" style={{ fontFamily: MONO, fontWeight: 700 }}>
              {(d.atCm / 100).toFixed(1)} m — {d.label}
            </text>
          </g>
        ))}
        {insts.map(it => {
          const pts = instPolyAt(it);
          const bad = overlaps.has(it.key);
          const dm2 = instDims(it);
          const dcross = divisions.some(d => it.y < d.atCm && it.y + dm2.h > d.atCm);
          const isSel = it.key === sel;
          const b = bbox(pts);
          return (
            <g key={it.key}>
              <polygon points={pts.map(p => p.join(",")).join(" ")}
                fill={bad ? "rgba(216,80,43,0.4)" : isSel ? "rgba(61,90,200,0.4)" : (multiSet ? hexToRgba(setColors[it.setLabel] || C.chalk, 0.4) : "rgba(242,239,230,0.22)")}
                stroke={bad ? C.mark : dcross ? "#D9A441" : isSel ? "#fff" : (multiSet ? setColors[it.setLabel] : C.chalk)}
                strokeWidth={isSel ? 0.35 : dcross ? 0.42 : 0.22} strokeLinejoin="round" />
              {(() => {
                const th = (it.rot + gEffOf(it)) * Math.PI / 180;
                const gdx = -Math.sin(th), gdy = Math.cos(th);
                const gcx = (b.minX + b.maxX) / 2, gcy = (b.minY + b.maxY) / 2;
                const gL = Math.min(b.maxX - b.minX, b.maxY - b.minY) * 0.32;
                return <line x1={gcx - gdx * gL} y1={gcy - gdy * gL} x2={gcx + gdx * gL} y2={gcy + gdy * gL}
                  stroke={isOffGrain(it, 0) ? "#D9A441" : "rgba(255,255,255,0.6)"} strokeWidth={0.14}
                  strokeDasharray="1.1 0.6" style={{ pointerEvents: "none" }} />;
              })()}
              {showLabels && (
                <text x={(b.minX + b.maxX) / 2} y={(b.minY + b.maxY) / 2} textAnchor="middle"
                  fontSize={isSel ? Math.min(1.8, Math.max(1.0, (b.maxX - b.minX) / 8)) : Math.min(1.5, Math.max(0.9, (b.maxX - b.minX) / 10))}
                  fill="#fff" opacity={isSel ? 1 : 0.8}
                  style={{ fontFamily: MONO, pointerEvents: "none" }}>
                  {isSel ? it.label : shortLabel(it)}{it.locked ? " 🔒" : ""}
                </text>
              )}
            </g>
          );
        })}
        <line x1={0} y1={usedLen} x2={fw} y2={usedLen} stroke="#fff" strokeWidth={0.15} strokeDasharray="1 0.6" opacity="0.8" />
        <text x={fw - 0.5} y={usedLen + 2.2} textAnchor="end" fontSize={1.8} fill="#fff" style={{ fontFamily: MONO }}>{usedLen.toFixed(1)} cm</text>
      </Stage>
          </div>
        </div>
      </div>

      <div className="grid gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <input style={{ ...inputStyle, maxWidth: 260 }} value={markerName} placeholder="Marker name (for saving)"
            onChange={e => setMarkerName(e.target.value)} />
          <Btn kind="ghost" small onClick={saveMarker}>Save marker</Btn>
          {toast && <div style={{ fontFamily: FONT, fontSize: 13, color: C.blue }}>{toast}</div>}
        </div>
        {(() => {
          // "Where else is this already laid out?" — answered from the marker
          // list summary, so it costs nothing to show. Two kinds of overlap
          // are worth knowing about and they aren't the same: another marker
          // for the SAME GARMENT usually means a re-nest you may want to
          // replace, whereas another marker merely sharing PIECES is normal
          // for a set and only worth flagging so a change here doesn't
          // silently disagree with a cutting sheet already printed.
          const nameOf = (id) => (savedMarkers.find(m => m.id === id)?.name) || "untitled";
          const curPieces = new Set(insts.map(it => it.patternId).filter(Boolean));
          const sameGarment = dbGarmentId ? savedMarkers.filter(m => m.dbGarmentId === dbGarmentId) : [];
          const sharePieces = savedMarkers.filter(m =>
            !sameGarment.some(s => s.id === m.id) &&
            Array.isArray(m.patternIds) && m.patternIds.some(p => curPieces.has(p)));
          if (!sameGarment.length && !sharePieces.length) return null;
          return (
            <div style={{ fontFamily: FONT, fontSize: 12, color: C.inkSoft, background: C.chalk, border: `1px solid ${C.borderSoft}`, borderRadius: 8, padding: "7px 10px" }}>
              {sameGarment.length > 0 && (
                <div>
                  <b style={{ color: C.ink }}>This garment is already in {sameGarment.length} marker{sameGarment.length !== 1 ? "s" : ""}:</b>{" "}
                  {sameGarment.map(m => `${m.name} (${m.usedLen}cm, ${m.efficiency}%)`).join(" · ")}
                  {" — saving under the same name replaces one; a new name keeps both."}
                </div>
              )}
              {sharePieces.length > 0 && (
                <div style={{ marginTop: sameGarment.length ? 4 : 0 }}>
                  Shares pieces with {sharePieces.length} other marker{sharePieces.length !== 1 ? "s" : ""}: {sharePieces.slice(0, 4).map(m => nameOf(m.id)).join(" · ")}
                  {sharePieces.length > 4 ? ` +${sharePieces.length - 4} more` : ""}.
                </div>
              )}
            </div>
          );
        })()}
      </div>
    </div>
  );
}

/* ============================================================
   PATTERN DETAIL
   ============================================================ */

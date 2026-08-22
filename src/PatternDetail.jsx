import { useState, useEffect } from "react";
import { C, FONT, MONO } from "./theme.js";
import { bbox, dist, principalAxisDeg } from "./geometry.js";
import { buildTiledPrintHTML, buildTrueSizeSVG, downloadBlob, outlineToSvgPath } from "./exports.js";
import { sDel, sGet, sSet } from "./storage.js";
import { fmtUnit, LenInput, unitLabel, useUnit } from "./units.jsx";
import { Btn, Stat } from "./ui.jsx";
import { Stage } from "./Stage.jsx";

export function PatternDetail({ id, onBack, onDeleted, onUpdated }) {
  const [dbGarments, setDbGarments] = useState([]);
  const [fitAll, setFitAll] = useState(true); // whole pattern visible, no cropping — the actual fix for the cut-off view
  useEffect(() => { (async () => { setDbGarments((await sGet("db-entries")) || []); })(); }, []);
  const { unit } = useUnit();
  const [rec, setRec] = useState(null);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(null);
  const [img, setImg] = useState(null);
  const [loading, setLoading] = useState(true);
  const [mPts, setMPts] = useState([]);
  const [confirmDel, setConfirmDel] = useState(false);
  const [grainMode, setGrainMode] = useState(false); // tap-two-points grain marking on the photo
  const [gPts, setGPts] = useState([]);
  const [gTyped, setGTyped] = useState("");
  const [toast, setToast] = useState("");

  useEffect(() => {
    (async () => {
      setLoading(true);
      const r = await sGet("pattern:" + id);
      setRec(r);
      if (r) {
        if (r.image) setImg({ url: r.image, w: r.imgW, h: r.imgH });
        else if (r.imageId) {
          const im = await sGet("img:" + r.imageId);
          if (im) setImg({ url: im.url, w: im.w, h: im.h });
        }
      }
      setLoading(false);
    })();
  }, [id]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  if (loading) return <div style={{ fontFamily: FONT, color: C.inkSoft, padding: 40, textAlign: "center" }}>Opening pattern…</div>;
  if (!rec) return (
    <div style={{ fontFamily: FONT, color: C.inkSoft, padding: 40, textAlign: "center" }}>
      This pattern's data couldn't be loaded. <Btn kind="ghost" small onClick={onBack}>Back to library</Btn>
    </div>
  );

  const cmPts = rec.outlinePx.map(p => [p[0] / rec.pxPerCm, p[1] / rec.pxPerCm]);
  const b = bbox(cmPts);
  const norm = cmPts.map(p => [p[0] - b.minX + 1, p[1] - b.minY + 1]);
  const wCm = b.maxX - b.minX + 2, hCm = b.maxY - b.minY + 2;

  const pieceInner = () => {
    let s = `<path d="${outlineToSvgPath(norm)}" fill="none" stroke="#000" stroke-width="0.06"/>`;
    if (rec.grainPx) {
      const gl = rec.grainPx.map(p => [p[0] / rec.pxPerCm - b.minX + 1, p[1] / rec.pxPerCm - b.minY + 1]);
      s += `<line x1="${gl[0][0].toFixed(1)}" y1="${gl[0][1].toFixed(1)}" x2="${gl[1][0].toFixed(1)}" y2="${gl[1][1].toFixed(1)}" stroke="#000" stroke-width="0.05" stroke-dasharray="1 0.5"/>`;
    }
    s += `<text x="${(wCm / 2).toFixed(1)}" y="${(hCm / 2).toFixed(1)}" text-anchor="middle" font-size="1.6" font-family="monospace">${rec.code || ""} ${rec.name || ""}</text>`;
    return s;
  };

  // Grain convention (shared with the nester): degrees the grain leans from
  // VERTICAL as traced, clockwise-on-screen positive, in (-90, 90].
  const degFromLine = (p1, p2) => {
    let d = Math.atan2(p2[1] - p1[1], p2[0] - p1[0]) * 180 / Math.PI - 90;
    while (d > 90) d -= 180;
    while (d <= -90) d += 180;
    return +d.toFixed(1);
  };
  const grainDeg = rec.grainDeg ?? (rec.grainPx ? degFromLine(rec.grainPx[0], rec.grainPx[1]) : null);
  const rawSuggest = principalAxisDeg(rec.outlinePx);
  const suggest = Math.abs(rawSuggest) <= 8 ? 0 : rawSuggest; // forgive slightly crooked photos
  // synthesise a display line through the piece centre for a given angle
  const lineForDeg = (deg) => {
    const ob = bbox(rec.outlinePx);
    const cx = (ob.minX + ob.maxX) / 2, cy = (ob.minY + ob.maxY) / 2;
    const L = Math.min(ob.maxX - ob.minX, ob.maxY - ob.minY) * 0.35;
    const r = deg * Math.PI / 180, dx = -Math.sin(r), dy = Math.cos(r);
    return [[cx - dx * L, cy - dy * L], [cx + dx * L, cy + dy * L]];
  };
  const saveGrain = async (deg, pxLine) => {
    try {
      const updated = { ...rec, grainDeg: deg, grainPx: pxLine || lineForDeg(deg) };
      await sSet("pattern:" + id, updated);
      const idx = (await sGet("pattern-index")) || [];
      await sSet("pattern-index", idx.map(p => p.id === id ? { ...p, grainDeg: deg } : p));
      setRec(updated);
      setGPts([]); setGrainMode(false); setGTyped("");
      onUpdated && onUpdated({ id, grainDeg: deg });
      setToast(`Grain saved — ${deg}° from vertical. Markers will nest to it.`);
    } catch (e) { setToast("Could not save grain: " + (e.message || "storage error")); }
  };

  const measureDown = (e, pt) => grainMode
    ? setGPts(ps => ps.length >= 2 ? [pt] : [...ps, pt])
    : setMPts(ps => ps.length >= 2 ? [pt] : [...ps, pt]);
  const mDist = mPts.length === 2 ? dist(mPts[0], mPts[1]) / rec.pxPerCm : null;
  const del = async () => { await sDel("pattern:" + id); onDeleted(id, rec.imageId || null); };

  return (
    <div className="grid gap-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <button onClick={onBack} style={{ fontFamily: MONO, fontSize: 12, color: C.blue, background: "none", border: "none", cursor: "pointer", padding: 0 }}>← Library</button>
          <h2 style={{ fontFamily: FONT, fontWeight: 700, fontSize: 22, color: C.ink }}>
            {rec.code && <span style={{ fontFamily: MONO, color: C.blue, marginRight: 8 }}>{rec.code}</span>}
            {rec.name || "Untitled piece"}
          </h2>
          <div style={{ fontFamily: FONT, fontSize: 13, color: C.inkSoft }}>
            {[rec.garment, rec.piece, rec.size && `size ${rec.size}`, rec.set].filter(Boolean).join(" · ")}
          </div>
        </div>
        <div className="flex gap-2 flex-wrap">
          <Btn kind="ghost" small onClick={() => {
            downloadBlob(`${rec.code || rec.name || "pattern"}.svg`, "image/svg+xml",
              buildTrueSizeSVG(wCm, hCm, pieceInner(), `${rec.code || ""} ${rec.name || "pattern"}`));
            setToast("SVG downloaded — 1 unit = 1 cm.");
          }}>SVG (true size)</Btn>
          <Btn kind="ghost" small onClick={() => {
            downloadBlob(`${rec.code || "pattern"}-print-a4.html`, "text/html",
              buildTiledPrintHTML(wCm, hCm, pieceInner(), `${rec.code || ""} ${rec.name || "pattern"}`, "A4"));
            setToast("A4 tiled pages downloaded — open and print at 100%.");
          }}>Print A4</Btn>
          <Btn kind="ghost" small onClick={() => {
            downloadBlob(`${rec.code || "pattern"}-print-a3.html`, "text/html",
              buildTiledPrintHTML(wCm, hCm, pieceInner(), `${rec.code || ""} ${rec.name || "pattern"}`, "A3"));
            setToast("A3 tiled pages downloaded — open and print at 100%.");
          }}>Print A3</Btn>
          <Btn kind="ghost" small onClick={() => {
            setForm({ name: rec.name || "", code: rec.code || "", garment: rec.garment || "", piece: rec.piece || "", size: rec.size || "", set: rec.set || "", notes: rec.notes || "", dbGarmentId: rec.dbGarmentId || "", seamCm: String(rec.seamCm ?? "1"), cutQty: String(rec.cutQty ?? "1"), mirror: !!rec.mirror });
            setEditing(v => !v);
          }}>{editing ? "Close edit" : "✎ Edit"}</Btn>
          {!confirmDel
            ? <Btn kind="danger" small onClick={() => setConfirmDel(true)}>Delete</Btn>
            : <>
                <Btn kind="ghost" small onClick={() => setConfirmDel(false)}>Keep</Btn>
                <Btn kind="danger" small onClick={del}>Delete permanently</Btn>
              </>}
        </div>
      </div>
      {toast && <div style={{ fontFamily: FONT, fontSize: 13, color: C.blue }}>{toast}</div>}

      {editing && form && (
        <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 14, padding: 20 }} className="grid gap-3 sm:grid-cols-3">
          <label className="block sm:col-span-3">
            <span style={{ fontFamily: MONO, fontSize: 11, letterSpacing: "0.08em", textTransform: "uppercase", color: C.inkSoft }}>Linked garment (Database) — this is what Marker Studio and the rest of the app use to find this piece</span>
            <select className="mt-1" style={{ width: "100%", padding: "9px 12px", borderRadius: 8, border: `1px solid ${C.fieldBorder}`, background: C.field, fontFamily: FONT, fontSize: 14, color: C.ink, outline: "none" }}
              value={form.dbGarmentId} onChange={e => {
                const gid = e.target.value;
                const g = dbGarments.find(x => x.id === gid);
                setForm(f => ({
                  ...f, dbGarmentId: gid,
                  garment: f.garment || (g?.garmentTypes || [])[0] || f.garment,
                  set: f.set || (g?.setNo ? `Set ${g.setNo}` : f.set),
                }));
              }}>
              <option value="">— not linked —</option>
              {dbGarments.map(g => <option key={g.id} value={g.id}>#{g.serial} {g.name || "unnamed"}{g.setNo ? ` (set ${g.setNo})` : ""}</option>)}
            </select>
          </label>
          {[["name", "Name"], ["code", "Code"], ["garment", "Garment"], ["piece", "Piece type"], ["size", "Size"], ["set", "Garment group / set"]].map(([k, label]) => (
            <label key={k} className="block">
              <span style={{ fontFamily: MONO, fontSize: 11, letterSpacing: "0.08em", textTransform: "uppercase", color: C.inkSoft }}>{label}</span>
              <input className="mt-1" style={{ width: "100%", padding: "9px 12px", borderRadius: 8, border: `1px solid ${C.fieldBorder}`, background: C.field, fontFamily: FONT, fontSize: 14, color: C.ink, outline: "none" }}
                value={form[k]} onChange={e => setForm({ ...form, [k]: e.target.value })} />
            </label>
          ))}
          <label className="block">
            <span style={{ fontFamily: MONO, fontSize: 11, letterSpacing: "0.08em", textTransform: "uppercase", color: C.inkSoft }}>Seam allowance ({unitLabel(unit)})</span>
            <div className="mt-1"><LenInput unit={unit} cm={form.seamCm} onCm={v => setForm({ ...form, seamCm: v })} /></div>
          </label>
          <label className="block">
            <span style={{ fontFamily: MONO, fontSize: 11, letterSpacing: "0.08em", textTransform: "uppercase", color: C.inkSoft }}>Cut quantity</span>
            <input className="mt-1" inputMode="numeric" style={{ width: "100%", padding: "9px 12px", borderRadius: 8, border: `1px solid ${C.fieldBorder}`, background: C.field, fontFamily: FONT, fontSize: 14, color: C.ink, outline: "none" }}
              value={form.cutQty} onChange={e => setForm({ ...form, cutQty: e.target.value })} />
          </label>
          <label className="flex items-center gap-2" style={{ fontFamily: FONT, fontSize: 14, color: C.ink, alignSelf: "end", paddingBottom: 9 }}>
            <input type="checkbox" checked={form.mirror} onChange={e => setForm({ ...form, mirror: e.target.checked })} />
            Mirrored pair
          </label>
          <label className="block sm:col-span-3">
            <span style={{ fontFamily: MONO, fontSize: 11, letterSpacing: "0.08em", textTransform: "uppercase", color: C.inkSoft }}>Notes</span>
            <input className="mt-1" style={{ width: "100%", padding: "9px 12px", borderRadius: 8, border: `1px solid ${C.fieldBorder}`, background: C.field, fontFamily: FONT, fontSize: 14, color: C.ink, outline: "none" }}
              value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} />
          </label>
          <div className="sm:col-span-3 flex justify-end">
            <Btn kind="blue" small onClick={async () => {
              try {
                const updated = { ...rec, ...form, seamCm: parseFloat(form.seamCm) || 0, cutQty: parseInt(form.cutQty) || 1 };
                await sSet("pattern:" + id, updated);
                const idx = (await sGet("pattern-index")) || [];
                const nidx = idx.map(p => p.id === id ? { ...p, name: form.name, code: form.code, garment: form.garment, piece: form.piece, size: form.size, set: form.set, dbGarmentId: form.dbGarmentId || null, cutQty: parseInt(form.cutQty) || 1, mirror: form.mirror } : p);
                await sSet("pattern-index", nidx);
                setRec(updated);
                setEditing(false);
                onUpdated && onUpdated({ id, ...form, dbGarmentId: form.dbGarmentId || null });
                setToast("Saved — name and details updated everywhere.");
              } catch (e) { setToast("Could not save: " + (e.message || "storage error")); }
            }}>Save changes</Btn>
          </div>
        </div>
      )}

      {img ? (
        <>
          <div className="flex items-center gap-3 flex-wrap">
            <div style={{ fontFamily: FONT, fontSize: 13, color: grainMode ? "#B08015" : C.inkSoft }}>
              {grainMode
                ? "Grain: tap two points ALONG the grain arrow printed on the paper pattern. A third tap starts over."
                : "Measure: tap two points — distance in real centimetres. A third tap starts over."}
            </div>
            <div className="flex-1" />
            <Btn kind={fitAll ? "blue" : "ghost"} small onClick={() => setFitAll(f => !f)}>⛶ {fitAll ? "Fit (whole pattern)" : "Full width"}</Btn>
          </div>
          <div style={fitAll ? { maxWidth: `${Math.max(20, (img.w / Math.max(1, img.h)) * 64).toFixed(1)}vh`, margin: "0 auto" } : undefined}>
          <Stage imgUrl={img.url} imgW={img.w} imgH={img.h} pxPerCm={rec.pxPerCm} onPointerDown={measureDown} hitTest={() => false}>
            {(z) => <>
              <polygon points={rec.outlinePx.map(p => p.join(",")).join(" ")}
                fill="rgba(242,239,230,0.14)" stroke={C.chalk} strokeWidth={z * img.w / 320} strokeLinejoin="round" />
              {rec.grainPx && (
                <line x1={rec.grainPx[0][0]} y1={rec.grainPx[0][1]} x2={rec.grainPx[1][0]} y2={rec.grainPx[1][1]}
                  stroke="rgba(255,255,255,0.7)" strokeWidth={z * img.w / 350} strokeDasharray={`${z * img.w / 80} ${z * img.w / 160}`} />
              )}
              {gPts.length === 2 && (
                <line x1={gPts[0][0]} y1={gPts[0][1]} x2={gPts[1][0]} y2={gPts[1][1]} stroke="#D9A441" strokeWidth={z * img.w / 300} strokeDasharray={`${z * img.w / 80} ${z * img.w / 160}`} />
              )}
              {gPts.map((p, i) => <circle key={"g" + i} cx={p[0]} cy={p[1]} r={z * img.w / 110} fill="#D9A441" />)}
              {mPts.length === 2 && (
                <line x1={mPts[0][0]} y1={mPts[0][1]} x2={mPts[1][0]} y2={mPts[1][1]} stroke={C.mark} strokeWidth={z * img.w / 280} />
              )}
              {mPts.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r={z * img.w / 100} fill={C.mark} />)}
              {mDist && (
                <text x={(mPts[0][0] + mPts[1][0]) / 2} y={(mPts[0][1] + mPts[1][1]) / 2 - z * img.w / 60}
                  textAnchor="middle" fontSize={z * img.w / 32} fill="#fff" stroke={C.ink} strokeWidth={z * img.w / 500} paintOrder="stroke"
                  style={{ fontFamily: MONO, fontWeight: 700 }}>{fmtUnit(mDist, unit)} {unitLabel(unit)}</text>
              )}
            </>}
          </Stage>
          </div>
        </>
      ) : (
        <div style={{ fontFamily: FONT, fontSize: 13, color: C.inkSoft, background: C.panel, border: `1px solid ${C.border}`, borderRadius: 12, padding: 16 }}>
          The source photo isn't available, but the verified geometry is intact — exports above still work at true size.
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <Stat label="Width" value={fmtUnit(rec.widthCm, unit)} unit={unitLabel(unit)} />
        <Stat label="Height" value={fmtUnit(rec.heightCm, unit)} unit={unitLabel(unit)} />
        <Stat label="Area" value={(rec.areaCm2 / 10000).toFixed(3)} unit="m²" />
        <Stat label="Perimeter" value={fmtUnit(rec.perimCm, unit)} unit={unitLabel(unit)} />
      </div>

      <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 12, padding: 16 }}>
        <div style={{ fontFamily: MONO, fontSize: 11, letterSpacing: "0.08em", textTransform: "uppercase", color: C.inkSoft, marginBottom: 6 }}>Grain line</div>
        <div style={{ fontFamily: FONT, fontSize: 14, color: C.ink, marginBottom: 10 }}>
          {grainDeg != null
            ? <>Marked: <b>{grainDeg}°</b> from vertical{rec.grainDeg == null ? " (derived from the drawn line — confirm below to lock it in)" : ""}. The nester aligns this to the fabric length.</>
            : <>Not marked — the nester assumes grain runs straight down the photo (0°).</>}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Btn kind="blue" small onClick={() => saveGrain(suggest)}>
            Use suggested {suggest}°{suggest === 0 && Math.abs(rawSuggest) > 0.5 ? ` (axis ${rawSuggest}°, snapped)` : ""}
          </Btn>
          {img && (
            <Btn kind={grainMode ? "blue" : "ghost"} small onClick={() => { setGrainMode(v => !v); setGPts([]); }}>
              {grainMode ? "Cancel drawing" : "✏ Draw on photo"}
            </Btn>
          )}
          {grainMode && gPts.length === 2 && (
            <Btn kind="blue" small onClick={() => saveGrain(degFromLine(gPts[0], gPts[1]), gPts)}>
              Save drawn grain ({degFromLine(gPts[0], gPts[1])}°)
            </Btn>
          )}
          <div className="flex items-center gap-1">
            <input inputMode="decimal" placeholder="deg" value={gTyped} onChange={e => setGTyped(e.target.value)}
              style={{ width: 64, padding: "6px 8px", borderRadius: 8, border: `1px solid ${C.fieldBorder}`, background: C.field, fontFamily: MONO, fontSize: 13, color: C.ink, outline: "none" }} />
            <Btn kind="ghost" small onClick={() => { const v = parseFloat(gTyped); if (!isNaN(v) && v > -90 && v <= 90) saveGrain(+v.toFixed(1)); else setToast("Enter degrees between -90 and 90."); }}>Set</Btn>
          </div>
        </div>
        <div style={{ fontFamily: FONT, fontSize: 12, color: C.inkSoft, marginTop: 8 }}>
          The suggestion is the outline's principal axis — pure geometry, no AI. Positive leans right, negative leans left. Mirrored pairs are handled automatically (their grain leans the opposite way).
        </div>
      </div>

      <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 12, padding: 16, fontFamily: FONT, fontSize: 14, color: C.ink }}>
        <div style={{ fontFamily: MONO, fontSize: 11, letterSpacing: "0.08em", textTransform: "uppercase", color: C.inkSoft, marginBottom: 6 }}>Cutting spec</div>
        Cut {rec.cutQty}{rec.mirror ? ", mirrored pair" : ""} · seam allowance {fmtUnit(rec.seamCm, unit)} {unitLabel(unit)}
        {rec.dbGarmentId ? ` · linked to ${(() => { const g = dbGarments.find(x => x.id === rec.dbGarmentId); return g ? "#" + g.serial + " " + (g.name || "unnamed") : "a garment"; })()}` : " · not linked to a Database garment"}
        {grainDeg != null ? ` · grain ${grainDeg}° from vertical` : " · no grain line recorded"}
        {rec.notes && <div style={{ marginTop: 8, color: C.inkSoft }}>{rec.notes}</div>}
      </div>
    </div>
  );
}

/* ============================================================
   FABRIC LIBRARY
   ============================================================ */

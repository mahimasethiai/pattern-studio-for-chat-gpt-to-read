import { useState, useEffect, useRef } from "react";
import { C, FONT } from "./theme.js";
import { Btn, inputStyle } from "./ui.jsx";
import { bbox } from "./geometry.js";

/* ============================================================
   dbShared — building blocks used across the Database's five
   views (schema defaults, small display components, the motif/
   design snapshot readers). Split out of Database.jsx so the
   table, board, orders and reports files can each import only
   what they need. Behaviour unchanged from the pre-split file.
   ============================================================ */

export const CORE_FIELDS = [
  { key: "name", label: "Name", type: "text", core: true },
  { key: "garmentTypes", label: "Garment", type: "multiselect", optionsKey: "garmentTypes", core: true },
  { key: "patternNo", label: "Garment No.", type: "text", core: true },
  { key: "setNo", label: "Set No.", type: "text", core: true },
  { key: "vendor", label: "Vendor", type: "select", optionsKey: "vendors", core: true },
  { key: "order", label: "Fabric order", type: "order", core: true },
  { key: "warp", label: "Warp", type: "warp", core: true },
  { key: "weft", label: "Weft", type: "weft", core: true },
  { key: "linkedGroup", label: "Linked group", type: "group", core: true },
  { key: "status", label: "Stage", type: "select", optionsKey: "statuses", core: true },
  { key: "dates", label: "Dates", type: "dates", core: true },
  { key: "notes", label: "Notes", type: "text", core: true },
];

// Stages mirror the studio's real flow: silhouette → pattern → fabric design
// → order placed → in production → ready. The dashboard pipeline and the
// follow-up alerts are driven by this list (still editable in Manage fields).

export const DEFAULT_SCHEMA = {
  fields: CORE_FIELDS.map(f => ({ ...f, visible: f.key !== "linkedGroup" })),
  garmentTypes: ["Kurta", "Pant", "Skirt", "Top", "Jacket", "Dress", "Drape", "Heavy"],
  vendors: [],
  statuses: ["Silhouette", "Pattern", "Fabric design", "Ordered", "In production", "Ready"],
};

export function newEntry() {
  return {
    id: "d" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name: "", garmentTypes: [], patternNo: "", setNo: "", vendor: "",
    warp: { type: "", color: "#D8CBB0" }, weft: [], linkedGroup: "", status: "",
    orderDate: "", followUpDate: "", fabricOrderId: "", segmentId: "", notes: "",
    weaveDesignId: "", // links to a weave-exchange:{id} record — a Weave Studio design imported for this garment
    custom: {}, createdAt: new Date().toISOString(), statusHistory: [],
  };
}

export function fieldValue(entry, f) {
  return f.core ? entry[f.key] : (entry.custom || {})[f.key];
}

export function setFieldValue(entry, f, v) {
  return f.core ? { ...entry, [f.key]: v } : { ...entry, custom: { ...(entry.custom || {}), [f.key]: v } };
}

/* ---------- swatch / color bits ---------- */

export const STATUS_COLORS = ["#8A8776", "#3D5AC8", "#D9A441", "#2C7A4B", "#B15FBD", "#3A9BA3"];

// Tiny outline silhouette of a linked pattern piece — shapes read faster than codes.

export const ORDER_STAGES = ["Designed", "Ordered", "In production", "Received"];

export function MiniPiece({ pts, title, size = 26, grain }) {
  if (!pts || pts.length < 3) return null;
  const b = bbox(pts);
  const w = (b.maxX - b.minX) || 1, h = (b.maxY - b.minY) || 1, pad = Math.max(w, h) * 0.1;
  return (
    <svg width={size} height={size} viewBox={`${b.minX - pad} ${b.minY - pad} ${w + 2 * pad} ${h + 2 * pad}`} preserveAspectRatio="xMidYMid meet">
      <title>{title || ""}</title>
      <polygon points={pts.map(p => p.join(",")).join(" ")} fill="rgba(61,90,200,0.12)" stroke="#3D5AC8" strokeWidth={Math.max(w, h) / 40} />
      {/* Grain line, when the piece has one. At thumbnail size the outline
          alone can leave two similar pieces hard to tell apart; the grain
          direction is often the thing that distinguishes them. */}
      {grain && grain.length >= 2 && (
        <line x1={grain[0][0]} y1={grain[0][1]} x2={grain[1][0]} y2={grain[1][1]}
          stroke="#D8502B" strokeWidth={Math.max(w, h) / 45} strokeDasharray={`${Math.max(w, h) / 18} ${Math.max(w, h) / 26}`} />
      )}
    </svg>
  );
}

// "What this cloth will read as": warp colour as the ground, weft colours as
// stripes across it. A rough preview, not a weave simulation — but far more
// informative at a glance than separate swatches.

export function WovenChip({ warp, weft }) {
  const ground = warp?.color || "#E4DCC8";
  const wefts = (weft || []).filter(w => w.color);
  const n = Math.max(wefts.length, 1);
  return (
    <svg width={46} height={24} style={{ borderRadius: 4, border: `1px solid ${C.border}`, display: "block" }}>
      <rect x="0" y="0" width="46" height="24" fill={ground} />
      {wefts.flatMap((w, i) =>
        Array.from({ length: 3 }).map((_, r) => (
          <rect key={i + "-" + r} x="0" y={1.5 + ((r * n + i) * 21) / (n * 3)} width="46" height={Math.max(1.5, 6 / n)} fill={w.color} opacity="0.92" />
        ))
      )}
    </svg>
  );
}

// The real rendered cloth from an imported Weave Studio design — a dataURL
// PNG, genuinely more accurate than WovenChip's warp/weft-stripe simulation
// since it's the actual weave. Falls back to nothing (caller decides) when
// no exchange is loaded yet.
export function WeaveSwatch({ exchange, w = 46, h = 24 }) {
  if (!exchange || !exchange.swatch) return null;
  return <img src={exchange.swatch} alt="" style={{ width: w, height: h, objectFit: "cover", borderRadius: 4, border: "1px solid #ccc", display: "block" }} />;
}

export function relTime(t) {

  const d = Math.floor((Date.now() - t) / 60000);
  if (d < 1) return "just now";
  if (d < 60) return d + " min ago";
  const h = Math.floor(d / 60);
  if (h < 24) return h + " h ago";
  return Math.floor(h / 24) + " d ago";
}

// Large woven swatch for the fabric wall — same warp-ground / weft-stripe
// reading as WovenChip, at wall scale.

export function WallChip({ warp, weft, w = 118, h = 62 }) {
  const ground = warp?.color || "#E4DCC8";
  const wefts = (weft || []).filter(x => x.color);
  const n = Math.max(wefts.length, 1);
  return (
    <svg width={w} height={h} style={{ borderRadius: 8, border: `1px solid ${C.border}`, display: "block", width: "100%" }}>
      <rect width={w} height={h} fill={ground} />
      {wefts.flatMap((x, i) => Array.from({ length: 4 }).map((_, r) => (
        <rect key={i + "-" + r} x="0" y={h * 0.06 + ((r * n + i) * (h * 0.88)) / (n * 4)} width={w} height={Math.max(3, (h * 0.22) / n)} fill={x.color} opacity="0.92" />
      )))}
    </svg>
  );
}

// Detail drawer: slides in from the right when a card is tapped (Board or
// Wall). Quick edits happen here without leaving the view; anything deep
// (weft colours, patterns) still goes to the full table via "Open in table".

export function Swatch({ color, onChange, title }) {
  return (
    <label title={title} style={{ position: "relative", display: "inline-block", width: 22, height: 22, borderRadius: 5, border: `1px solid ${C.border}`, background: color || "#eee", cursor: onChange ? "pointer" : "default" }}>
      {onChange && (
        <input type="color" value={color || "#D8CBB0"} onChange={e => onChange(e.target.value)}
          style={{ position: "absolute", inset: 0, opacity: 0, width: "100%", height: "100%", cursor: "pointer" }} />
      )}
    </label>
  );
}

/* ---------- yarn colour ---------- */

// The placeholder every new warp and every freshly-added weft starts on.
// Named because it needs to be RECOGNISED, not just reused: an untouched
// default is not a design decision, so anything summarising "colours used"
// has to be able to tell it apart from a colour someone actually picked.
export const DEFAULT_YARN_COLOR = "#D8CBB0";

/* ---------- buffered text cell ---------- */

// Holds the typed text locally and reports it once, on blur or Enter, instead
// of on every keystroke. The previous inline <input> called back per character,
// and each call rewrote the WHOLE entries array to IndexedDB: at ~970 bytes an
// entry, a 200-garment database wrote ~190KB per keystroke, so typing a 30-
// character note moved about 5.5MB. It also had the controlled-input-over-
// async-state hazard that made decimals impossible to type in LenInput — the
// displayed value came from state a save round-trip away, so fast typing can
// compute the next change from a stale value and drop a character.
//
// Escape cancels back to the original value; blur and Enter commit. onDone
// closes the editor and is called after the commit either way.
export function TextCell({ value, onCommit, onDone, style, placeholder, autoFocus = true }) {
  const [text, setText] = useState(value || "");
  const cancelled = useRef(false);
  // Re-seed if the row's stored value changes underneath the editor (e.g. a
  // bulk edit lands while this cell is open) — but never mid-typing, since
  // this only fires when `value` itself actually changes.
  useEffect(() => { setText(value || ""); }, [value]);
  const commit = () => {
    if (cancelled.current) { cancelled.current = false; onDone && onDone(); return; }
    if ((value || "") !== text) onCommit(text);
    onDone && onDone();
  };
  return (
    // autoFocus is opt-out because several of these render at once in the weft
    // list; if they all grabbed focus the last one would win and the earlier
    // rows would be uneditable.
    <input autoFocus={autoFocus} value={text} placeholder={placeholder}
      onChange={e => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={e => {
        if (e.key === "Enter") { e.currentTarget.blur(); }
        else if (e.key === "Escape") { cancelled.current = true; setText(value || ""); e.currentTarget.blur(); }
      }}
      style={style} />
  );
}

export function WarpCell({ value, onChange, editing, onStartEdit }) {
  const v = value || { type: "", color: "#D8CBB0" };
  if (!editing) {
    return (
      <button onClick={onStartEdit} style={{ display: "flex", alignItems: "center", gap: 6, background: "none", border: "none", cursor: "pointer", padding: 2 }}>
        <Swatch color={v.color} title={`${v.type || "warp"} ${v.color || ""}`} />
        <span style={{ fontFamily: FONT, fontSize: 12, color: C.ink }}>{v.type || <span style={{ color: C.inkSoft }}>—</span>}</span>
      </button>
    );
  }
  return (
    <div className="flex items-center gap-1">
      <Swatch color={v.color} onChange={c => onChange({ ...v, color: c })} />
      <TextCell value={v.type} placeholder="type" onCommit={t => onChange({ ...v, type: t })}
        style={{ ...inputStyle, width: 90, padding: "4px 6px", fontSize: 12 }} />
    </div>
  );
}

export function WeftCell({ value, warp, onChange, editing, onStartEdit }) {
  const list = value || [];
  if (!editing) {
    return (
      <button onClick={onStartEdit} style={{ display: "flex", alignItems: "center", gap: 6, background: "none", border: "none", cursor: "pointer", padding: 2 }}>
        <WovenChip warp={warp} weft={list} />
        {list.length ? list.map((w, i) => <Swatch key={i} color={w.color} title={`${w.type || "weft"} ${w.color || ""}`} />) : <span style={{ fontFamily: FONT, fontSize: 13, color: C.inkSoft }}>tap to add</span>}
      </button>
    );
  }
  return (
    <div className="grid gap-1" style={{ minWidth: 160 }}>
      {list.map((w, i) => (
        <div key={i} className="flex items-center gap-1">
          <Swatch color={w.color} onChange={c => { const next = [...list]; next[i] = { ...w, color: c }; onChange(next); }} />
          <TextCell value={w.type} placeholder="type" autoFocus={false}
            onCommit={t => { const next = [...list]; next[i] = { ...w, type: t }; onChange(next); }}
            style={{ ...inputStyle, width: 80, padding: "4px 6px", fontSize: 12 }} />
          <button onClick={() => onChange(list.filter((_, j) => j !== i))} style={{ background: "none", border: "none", color: C.mark, cursor: "pointer", fontSize: 13 }}>✕</button>
        </div>
      ))}
      <Btn kind="ghost" small onClick={() => onChange([...list, { type: "", color: "#D8CBB0" }])} style={{ padding: "3px 8px", fontSize: 11 }}>+ colour</Btn>
    </div>
  );
}

/* ---------- smart-paste importer ---------- */

// Best-effort candidate extraction — a starting point for review, never
// auto-committed. Looks for "Name(s) TypeToken PatternNo[-SetNo]" runs,
// where TypeToken matches one of the configured garment types (by full
// name or a couple of common short codes).

export function extractMotifs(parsed) {
  const data = parsed?.data || parsed || {};
  const out = [];
  const seen = new Set();
  const consider = (val) => {
    if (!Array.isArray(val)) return;
    for (const m of val) {
      if (m && typeof m === "object" && m.id && (m.name || m.title) && !seen.has(m.id)) {
        seen.add(m.id);
        const links = m.garmentIds || m.dbGarmentIds || m.linkedGarments || m.garments || [];
        const cols = m.colors || m.palette || m.colours || [];
        out.push({ id: m.id, name: m.name || m.title, garmentIds: Array.isArray(links) ? links : [], colors: Array.isArray(cols) ? cols.filter(c => typeof c === "string") : [] });
      }
    }
  };
  for (const [k, v] of Object.entries(data)) {
    if (!/motif/i.test(k)) continue;
    let val = v;
    if (typeof val === "string") { try { val = JSON.parse(val); } catch { continue; } }
    consider(val);
    if (val && typeof val === "object" && !Array.isArray(val)) for (const inner of Object.values(val)) consider(inner);
  }
  return out;
}

// Design-level colours — the new colour authority. Colours the user chose on
// Motif Studio's DESIGN TABLE for a specific garment outrank motif-level
// preset colours. Preferred source: the "design-index" contract
// [{id, name, garmentId, baseColor, colors[]}]; fallback: mine raw
// motifdesign:* records present in full snapshots (tolerant hex walk, since
// the placement schema may evolve).

export function collectHexes(o, out, depth) {
  if (out.size >= 12 || depth > 6 || o == null) return;
  if (typeof o === "string") {
    if (/^#[0-9a-fA-F]{6}$/.test(o) || /^#[0-9a-fA-F]{3}$/.test(o)) out.add(o.toLowerCase());
    return;
  }
  if (Array.isArray(o)) { for (const v of o) collectHexes(v, out, depth + 1); return; }
  if (typeof o === "object") { for (const v of Object.values(o)) collectHexes(v, out, depth + 1); }
}

export function extractDesigns(parsed) {
  const data = parsed?.data || parsed || {};
  const out = [];
  let idx = data["design-index"];
  if (typeof idx === "string") { try { idx = JSON.parse(idx); } catch { idx = null; } }
  if (Array.isArray(idx)) {
    for (const d of idx) {
      if (!d || !d.garmentId) continue;
      out.push({ id: d.id || "", name: d.name || "", garmentId: d.garmentId, baseColor: d.baseColor || null, colors: Array.isArray(d.colors) ? d.colors.filter(c => typeof c === "string") : [] });
    }
    if (out.length) return out;
  }
  for (const [k, v] of Object.entries(data)) {
    if (!k.startsWith("motifdesign")) continue;
    let d = v;
    if (typeof d === "string") { try { d = JSON.parse(d); } catch { continue; } }
    if (!d || typeof d !== "object" || !d.designGarmentId) continue;
    const hex = new Set();
    collectHexes(d.placements, hex, 0);
    out.push({ id: k.split(":")[1] || k, name: d.name || "", garmentId: d.designGarmentId, baseColor: d.baseColor || null, colors: [...hex] });
  }
  return out;
}

/* ---------- vendor-facing weave order sheet: warp, width, segments — NO garments ---------- */

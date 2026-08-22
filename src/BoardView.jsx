import { useState, useEffect, useRef } from "react";
import { C, FONT, MONO } from "./theme.js";
import { Btn, inputStyle } from "./ui.jsx";
import { SET_PALETTE } from "./theme.js";
import { STATUS_COLORS, WovenChip, WallChip, WeaveSwatch } from "./dbShared.jsx";
import { downloadBlob } from "./exports.js";
import { buildBoardPrintHTML, buildBoardVisualPrintHTML } from "./Reports.jsx";
import { sGet } from "./storage.js";

/* ============================================================
   BoardView — the drawer (quick-edit overlay), the kanban/rows
   board, and the fabric wall. Split out of Database.jsx; the
   shell owns all state and passes it down, so behaviour is
   unchanged from the pre-split file.
   ============================================================ */

export function DetailDrawer({ entry, schema, orders, pieces, motifs, designs, onUpdate, onClose, onOpenTable, addOption, importWeaveExchange, weaveDesignFor }) {
  const [tab, setTab] = useState("overview");
  const [weaveExchange, setWeaveExchange] = useState(null);
  // Fetched on demand, one drawer at a time — the full exchange (swatches,
  // motif thumbs) can be sizeable, so it's never kept in the shell's own
  // state, only pulled in when a garment with one is actually opened.
  useEffect(() => {
    setWeaveExchange(null);
    if (!entry?.weaveDesignId) return;
    let cancelled = false;
    sGet("weave-exchange:" + entry.weaveDesignId).then(x => { if (!cancelled) setWeaveExchange(x); }).catch(() => { });
    return () => { cancelled = true; };
  }, [entry?.weaveDesignId]);
  if (!entry) return null;
  const si = schema.statuses.indexOf(entry.status || "");
  const ord = orders.find(o => o.id === entry.fabricOrderId);
  const tabBtn = (k, label) => (
    <button onClick={() => setTab(k)}
      style={{ fontFamily: FONT, fontWeight: 600, fontSize: 12.5, padding: "7px 4px", background: "none", border: "none", borderBottom: `2px solid ${tab === k ? C.blue : "transparent"}`, color: tab === k ? C.blue : C.inkSoft, cursor: "pointer" }}>
      {label}
    </button>
  );
  const selectWithNew = (value, options, onSet, placeholder, field) => (
    <select value={value || ""} onChange={e => {
      if (e.target.value === "__new__") {
        const v2 = window.prompt("New value:");
        if (v2 && v2.trim()) { if (field) addOption(v2.trim(), field); onSet(v2.trim()); }
        return;
      }
      onSet(e.target.value);
    }} style={{ ...inputStyle, padding: "7px 10px", fontSize: 13 }}>
      <option value="">{placeholder || "—"}</option>
      {options.map(o => <option key={o} value={o}>{o}</option>)}
      <option value="__new__">+ New…</option>
    </select>
  );
  const row = (label, node) => (
    <div className="grid gap-1" style={{ marginBottom: 12 }}>
      <span style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.06em", textTransform: "uppercase", color: C.inkSoft }}>{label}</span>
      {node}
    </div>
  );
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(35,34,28,0.35)", zIndex: 60, display: "flex", justifyContent: "flex-end" }}>
      <div onClick={e => e.stopPropagation()} style={{ width: "min(380px, 92vw)", height: "100%", background: C.ivory || C.panel2, boxShadow: "-8px 0 24px rgba(0,0,0,0.18)", overflowY: "auto", padding: "18px 20px" }}>
        <div className="flex items-start justify-between gap-2" style={{ marginBottom: 4 }}>
          <div>
            <div style={{ fontFamily: MONO, fontSize: 11, color: C.blue }}>#{entry.serial}</div>
            <input value={entry.name || ""} placeholder="unnamed" onChange={e => onUpdate({ name: e.target.value })}
              style={{ fontFamily: FONT, fontWeight: 700, fontSize: 18, color: C.ink, border: "none", background: "none", outline: "none", padding: 0, width: "100%" }} />
          </div>
          <button onClick={onClose} style={{ background: "none", border: "none", fontSize: 20, color: C.inkSoft, cursor: "pointer", lineHeight: 1 }}>×</button>
        </div>
        <div className="flex items-center gap-4" style={{ borderBottom: `1px solid ${C.border}`, marginBottom: 16 }}>
          {tabBtn("overview", "Overview")}
          {tabBtn("notes", "Notes")}
          {tabBtn("timeline", "Timeline")}
        </div>

        {tab === "overview" && (
          <div>
            {row("Garment type", (schema.fields.find(x => x.key === "garmentTypes")?.multi === true) ? (
              <div className="flex flex-wrap gap-1">
                {(schema.garmentTypes || []).map(t => {
                  const on = (entry.garmentTypes || []).includes(t);
                  return (
                    <button key={t} onClick={() => onUpdate({ garmentTypes: on ? entry.garmentTypes.filter(x => x !== t) : [...(entry.garmentTypes || []), t] })}
                      style={{ fontFamily: FONT, fontSize: 11, fontWeight: 600, padding: "3px 10px", borderRadius: 999, cursor: "pointer", border: `1px solid ${on ? C.blue : C.border}`, background: on ? C.blueSoft : "transparent", color: on ? C.blue : C.inkSoft }}>
                      {t}
                    </button>
                  );
                })}
              </div>
            ) : (
              selectWithNew((entry.garmentTypes || [])[0] || "", schema.garmentTypes || [],
                v => onUpdate({ garmentTypes: v ? [v] : [] }), "— set type —",
                schema.fields.find(x => x.key === "garmentTypes"))
            ))}
            {row("Stage", selectWithNew(entry.status, schema.statuses, v => onUpdate({ status: v }), "— set stage —", schema.fields.find(f3 => f3.key === "status")))}
            {row("Vendor", selectWithNew(entry.vendor, schema.vendors, v => onUpdate({ vendor: v }), "— set vendor —", schema.fields.find(f3 => f3.key === "vendor")))}
            {row("Set No.", <input value={entry.setNo || ""} onChange={e => onUpdate({ setNo: e.target.value })} style={{ ...inputStyle, padding: "7px 10px", fontSize: 13 }} />)}
            {row("Cloth", <WovenChip warp={entry.warp} weft={entry.weft} />)}
            {row("Weave Studio", entry.weaveDesignId ? (
              weaveExchange ? (
                <div className="grid gap-2">
                  <div className="flex items-center gap-2">
                    <WeaveSwatch exchange={weaveExchange} w={90} h={68} />
                    <div style={{ fontFamily: FONT, fontSize: 12, color: C.ink }}>
                      <div style={{ fontWeight: 600 }}>{weaveExchange.source?.designName || weaveExchange.fabric?.name || "Untitled design"}</div>
                      <div style={{ color: C.inkSoft, fontSize: 11 }}>finished {weaveExchange.fabric?.finishedWidthCm ?? "?"} × {weaveExchange.fabric?.finishedLengthCm ?? "?"} cm</div>
                    </div>
                  </div>
                  {(weaveExchange.yarns || []).length > 0 && (
                    <div className="flex items-center gap-1 flex-wrap">
                      {weaveExchange.yarns.map(y => (
                        <span key={y.id} title={y.name} style={{ width: 14, height: 14, borderRadius: 3, background: y.color, border: `1px solid ${C.border}`, display: "inline-block" }} />
                      ))}
                    </div>
                  )}
                  {(weaveExchange.motifs || []).length > 0 && (
                    <div style={{ fontFamily: MONO, fontSize: 11, color: "#B15FBD" }}>{weaveExchange.motifs.length} motif{weaveExchange.motifs.length !== 1 ? "s" : ""} from the weave</div>
                  )}
                  <label style={{ fontFamily: FONT, fontSize: 11, color: C.blue, cursor: "pointer", width: "fit-content" }}>
                    replace with a newer export…
                    <input type="file" accept=".json,application/json" style={{ display: "none" }}
                      onChange={e => { const f = e.target.files?.[0]; if (f) importWeaveExchange(f, entry.id); e.target.value = ""; }} />
                  </label>
                </div>
              ) : <div style={{ fontFamily: FONT, fontSize: 12, color: C.inkSoft }}>Loading…</div>
            ) : (
              <label style={{ fontFamily: FONT, fontSize: 13, color: C.blue, cursor: "pointer" }}>
                ⇄ Import from Weave Studio (.json export)
                <input type="file" accept=".json,application/json" style={{ display: "none" }}
                  onChange={e => { const f = e.target.files?.[0]; if (f) importWeaveExchange(f, entry.id); e.target.value = ""; }} />
              </label>
            ))}
            {ord && row("Fabric order", <div style={{ fontFamily: MONO, fontSize: 12, color: C.ink }}>ORD-{ord.serial} · {ord.vendor || ""}</div>)}
            {entry.markerLenCm > 0 && row("Marker", <div style={{ fontFamily: MONO, fontSize: 12, color: C.ink }}>✂ {(entry.markerLenCm / 100).toFixed(2)} m{entry.markerEfficiency ? ` · ${entry.markerEfficiency}%` : ""}</div>)}
            {pieces.length > 0 && row("Patterns", <div style={{ fontFamily: MONO, fontSize: 12, color: C.blue }}>{pieces.length} linked</div>)}
            {(motifs.length > 0 || designs.length > 0) && row("Motifs & designs", <div style={{ fontFamily: MONO, fontSize: 12, color: "#B15FBD" }}>{motifs.length} motif{motifs.length !== 1 ? "s" : ""}{designs.length ? ` · ${designs.length} design${designs.length !== 1 ? "s" : ""}` : ""}</div>)}
            {schema.fields.filter(f => !f.core && f.visible).map(f => {
              const raw = (entry.custom || {})[f.key];
              const set = (v) => onUpdate({ custom: { ...(entry.custom || {}), [f.key]: v } });
              if (f.type === "select") return row(f.label, selectWithNew(raw, f.options || [], v => set(v), "—", f));
              if (f.type === "color") return row(f.label, <input type="color" value={raw || "#D8CBB0"} onChange={e => set(e.target.value)} style={{ width: 34, height: 30, border: `1px solid ${C.border}`, borderRadius: 6, padding: 1, background: "#fff" }} />);
              if (f.type === "date") return row(f.label, <input type="date" value={raw || ""} onChange={e => set(e.target.value)} style={{ ...inputStyle, padding: "7px 10px", fontSize: 13 }} />);
              return row(f.label, <input value={raw || ""} onChange={e => set(e.target.value)} style={{ ...inputStyle, padding: "7px 10px", fontSize: 13 }} />);
            })}
          </div>
        )}

        {tab === "notes" && (
          <textarea value={entry.notes || ""} onChange={e => onUpdate({ notes: e.target.value })} rows={10}
            placeholder="Notes on this garment…" style={{ ...inputStyle, fontFamily: FONT, fontSize: 13, width: "100%", resize: "vertical" }} />
        )}

        {tab === "timeline" && (
          <div className="grid gap-2">
            {entry.createdAt && (
              <div style={{ fontFamily: FONT, fontSize: 12.5, color: C.ink }}>
                <span style={{ fontFamily: MONO, fontSize: 10, color: C.inkSoft, marginRight: 8 }}>{new Date(entry.createdAt).toLocaleDateString()}</span>
                Added to the database
              </div>
            )}
            {[...(entry.statusHistory || [])].reverse().map((h, i) => (
              <div key={i} style={{ fontFamily: FONT, fontSize: 12.5, color: C.ink }}>
                <span style={{ fontFamily: MONO, fontSize: 10, color: C.inkSoft, marginRight: 8 }}>{new Date(h.at).toLocaleDateString()}</span>
                Moved to <b>{h.status || "—"}</b>
              </div>
            ))}
            {!(entry.statusHistory || []).length && <div style={{ fontFamily: FONT, fontSize: 12.5, color: C.inkSoft }}>No stage changes recorded yet — this fills in as the garment moves through the pipeline.</div>}
          </div>
        )}

        <div style={{ marginTop: 20 }}>
          <Btn kind="ghost" small onClick={onOpenTable}>Open in table for full editing →</Btn>
        </div>
      </div>
    </div>
  );
}

export function BoardView({
  entries, schema, saveSchema, orders, piecesFor,
  boardBy, setBoardBy, boardMode, setBoardMode, collapsedRows, setCollapsedRows,
  moving, setMoving, dragRef, updateEntry, saveEntries, newEntry, nextSerial, setDrawerId, setToast,
  dense, setDense, weaveDesignFor, totalCount,
}) {
  const [printOrient, setPrintOrient] = useState("portrait");
  const [printFit, setPrintFit] = useState("multipage"); // "multipage" never drops content; "onepage" shrinks everything onto one sheet
  // Which secondary panel is open, if any: "cards" | "print" | null.
  // The header used to show every control at once — group-by pills, a
  // density toggle, two print-orientation buttons, two print-fit buttons,
  // two print actions, the layout toggle and a row of card-field pills — in
  // one flat wrapping row at roughly equal weight. The print settings in
  // particular are only meaningful in the seconds around pressing Print, so
  // they cost attention on every other view of the board. Both groups now
  // live behind a disclosure, leaving only the controls that change what
  // you're looking at.
  const [panel, setPanel] = useState(null);
  const togglePanel = (p) => setPanel(cur => (cur === p ? null : p));

  // A plain mouse wheel only emits vertical deltas, so a horizontally
  // scrolling board is genuinely unreachable without a touchpad — that's an
  // accessibility gap, not a preference. Translate vertical wheel movement
  // into horizontal scrolling while the pointer is over the board.
  const scrollRef = useRef(null);
  const [scrollState, setScrollState] = useState({ left: false, right: false });
  const syncArrows = () => {
    const el = scrollRef.current;
    if (!el) return;
    setScrollState({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
  };
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e) => {
      // Leave real horizontal input (touchpad, shift-wheel) alone.
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      const atStart = el.scrollLeft <= 0, atEnd = el.scrollLeft + el.clientWidth >= el.scrollWidth - 1;
      // Critically, fall through to normal page scrolling at either end —
      // otherwise the board traps the wheel and the page can't be scrolled
      // past it, which is far more annoying than the original problem.
      if ((e.deltaY < 0 && atStart) || (e.deltaY > 0 && atEnd)) return;
      e.preventDefault();
      el.scrollLeft += e.deltaY;
      syncArrows();
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("scroll", syncArrows, { passive: true });
    syncArrows();
    const ro = new ResizeObserver(syncArrows);
    ro.observe(el);
    return () => { el.removeEventListener("wheel", onWheel); el.removeEventListener("scroll", syncArrows); ro.disconnect(); };
  }, [boardMode, dense, panel]);
  const nudge = (dir) => { const el = scrollRef.current; if (el) el.scrollLeft += dir * Math.max(240, el.clientWidth * 0.8); };

        // Group by ANY choice or text field, custom fields included. Configured
        // option lists give the column order; values found only in the data are
        // appended so nothing ever silently disappears from the board.
        const groupable = schema.fields.filter(f2 => ["select", "multiselect", "text"].includes(f2.type) && !["name", "notes"].includes(f2.key));
        const G = groupable.find(f2 => f2.key === boardBy) || groupable[0];
        const valOf = (e) => G.core ? e[G.key] : (e.custom || {})[G.key];
        const configured = G.optionsKey ? (schema[G.optionsKey] || []) : (G.options || null);
        const seen = new Set();
        for (const e of entries) { const v = valOf(e); for (const x of (Array.isArray(v) ? v : [v])) if (x) seen.add(String(x)); }
        const cols = [...(configured ? [...configured, ...[...seen].filter(v => !configured.includes(v))] : [...seen].sort((a2, b2) => String(a2).localeCompare(String(b2), undefined, { numeric: true }))), "—"];
        const colLabel = (v) => G.key === "setNo" && v !== "—" ? "Set " + v : v;
        const hasVal = (e, v) => { const x = valOf(e); return Array.isArray(x) ? x.includes(v) : String(x || "") === v; };
        const inCol = (v) => v === "—" ? entries.filter(e => { const x = valOf(e); return Array.isArray(x) ? !x.length : !x; }) : entries.filter(e => hasVal(e, v));
        const colColor = (v, i) => G.key === "status"
          ? STATUS_COLORS[schema.statuses.indexOf(v) % STATUS_COLORS.length] || C.inkSoft
          : SET_PALETTE[i % SET_PALETTE.length];
        const applyMoveTo = (target, id, fromCol) => {
          const e = entries.find(x => x.id === id);
          if (!e) return;
          let patch;
          if (G.type === "multiselect") {
            const cur = (G.core ? e[G.key] : (e.custom || {})[G.key]) || [];
            const base = cur.filter(x => x !== fromCol && x !== target);
            const v = target === "—" ? base : [...base, target];
            patch = G.core ? { [G.key]: v } : { custom: { ...(e.custom || {}), [G.key]: v } };
          } else {
            const v = target === "—" ? "" : target;
            patch = G.core ? { [G.key]: v } : { custom: { ...(e.custom || {}), [G.key]: v } };
          }
          updateEntry(e.id, patch);
          setToast(`#${e.serial} → ${target === "—" ? "unassigned" : colLabel(target)}.`);
        };
        const applyMove = (target) => { if (moving) applyMoveTo(target, moving.id, moving.fromCol); setMoving(null); };
        const toggleCollapsed = (cv) => setCollapsedRows(cs => { const n = new Set(cs); n.has(cv) ? n.delete(cv) : n.add(cv); return n; });
        // Every card element is now a toggle — built-ins included. boardShow
        // (when saved) is the whole list; otherwise built-ins default ON plus
        // any legacy boardFields extras, so existing setups look unchanged.
        const BUILTIN_CARD = [["cloth", "Cloth"], ["status", "Stage"], ["setNo", "Set"], ["pats", "Patterns"], ["marker", "Marker"]];
        const builtinKeys = new Set(BUILTIN_CARD.map(b => b[0]));
        const effShow = schema.boardShow ?? [...BUILTIN_CARD.map(b => b[0]), ...(schema.boardFields || [])];
        const toggleShow = (k) => saveSchema({ ...schema, boardShow: effShow.includes(k) ? effShow.filter(x => x !== k) : [...effShow, k] });
        // "+ Add card" per column (from the mockup) — new garment pre-set to
        // this column's group value, drawer opens immediately to name it.
        const addCardTo = (target) => {
          const patch = target === "—" ? {} : (G.type === "multiselect"
            ? (G.core ? { [G.key]: [target] } : { custom: { [G.key]: [target] } })
            : (G.core ? { [G.key]: target } : { custom: { [G.key]: target } }));
          const e2 = { ...newEntry(), serial: nextSerial(), ...patch };
          saveEntries([...entries, e2]);
          setDrawerId(e2.id);
        };

        const Card = ({ e, cv, compact }) => {
          const si = schema.statuses.indexOf(e.status || "");
          const pats = piecesFor(e).length;
          const isMoving = moving && moving.id === e.id;
          return (
            <div
              draggable
              onDragStart={ev => { dragRef.current = { id: e.id, fromCol: cv }; ev.dataTransfer.effectAllowed = "move"; }}
              onDragEnd={() => { dragRef.current = null; }}
              onClick={() => { if (moving) return; setDrawerId(e.id); }}
              style={{ textAlign: "left", background: C.panel2, border: isMoving ? `2px solid ${C.blue}` : `1px solid ${C.border}`, borderRadius: 10, padding: (compact || dense) ? "6px 9px" : "8px 10px", cursor: "pointer", display: "grid", gap: (compact || dense) ? 3 : 5, ...(compact ? { minWidth: 150, maxWidth: 230 } : { width: "auto" }) }}>
              <div className="flex items-start justify-between gap-2" style={{ fontFamily: FONT, fontWeight: 600, fontSize: compact ? 12 : 13, color: C.ink, lineHeight: 1.25 }}>
                <span><span style={{ fontFamily: MONO, fontSize: compact ? 10 : 11, color: C.blue, marginRight: 5 }}>#{e.serial}</span>{e.name || "unnamed"}</span>
                <span onClick={ev => { ev.stopPropagation(); setMoving(m => m && m.id === e.id ? null : { id: e.id, fromCol: cv }); }}
                  title="Tap: move to another column (or drag on desktop)" style={{ cursor: "grab", fontFamily: MONO, fontSize: 12, color: isMoving ? C.blue : C.inkSoft, padding: "0 2px", userSelect: "none" }}>⋮⋮</span>
              </div>
              {effShow.includes("cloth") && <WovenChip warp={e.warp} weft={e.weft} />}
              <div className="flex items-center gap-2 flex-wrap" style={{ fontFamily: MONO, fontSize: 10, color: C.inkSoft }}>
                {effShow.includes("status") && si >= 0 && <span className="flex items-center gap-1"><span style={{ width: 7, height: 7, borderRadius: "50%", background: STATUS_COLORS[si % STATUS_COLORS.length], display: "inline-block" }} />{e.status}</span>}
                {effShow.includes("setNo") && e.setNo && <span>set {e.setNo}</span>}
                {effShow.includes("pats") && pats > 0 && <span style={{ color: C.blue }}>{pats} pat</span>}
                {effShow.includes("marker") && e.markerLenCm > 0 && <span>✂ {(e.markerLenCm / 100).toFixed(1)} m</span>}
                {e.weaveDesignId && <span title={weaveDesignFor(e)?.designName || ""} style={{ color: "#2C7A4B" }}>⇄ weave</span>}
              </div>
              {/* Previously gated on !(compact || dense), which meant rows
                  mode — which always renders compact — silently dropped every
                  field chosen in "Card fields", no matter what was ticked.
                  That picker is an explicit statement of what to show;
                  density should change how big it is, not whether it exists.
                  Now always rendered, just smaller when compact. */}
              {effShow.filter(fk => !builtinKeys.has(fk)).map(fk => {
                const f = schema.fields.find(x => x.key === fk);
                if (!f) return null;
                const raw = f.core ? e[f.key] : (e.custom || {})[f.key];
                let val = null;
                if (f.type === "multiselect") val = (raw || []).join(", ");
                else if (f.type === "dates") val = e.followUpDate ? "f-up " + e.followUpDate : (e.orderDate ? "ord " + e.orderDate : "");
                else if (f.type === "order") { const o2 = orders.find(x => x.id === e.fabricOrderId); val = o2 ? "ORD-" + o2.serial : ""; }
                else if (f.type === "color") return raw ? (
                  <div key={fk} className="flex items-center gap-1" style={{ fontFamily: MONO, fontSize: 10, color: C.inkSoft }}>
                    {f.label}: <span style={{ width: 11, height: 11, borderRadius: 3, background: raw, border: `1px solid ${C.border}`, display: "inline-block" }} />
                  </div>
                ) : null;
                else val = raw;
                return val ? <div key={fk} style={{ fontFamily: MONO, fontSize: (compact || dense) ? 9 : 10, color: C.inkSoft, lineHeight: 1.35, overflowWrap: "anywhere" }}>{f.label}: <span style={{ color: C.ink }}>{String(val)}</span></div> : null;
              })}
            </div>
          );
        };

        const ColHeader = ({ cv, ci, count, vertical }) => {
          const col = cv === "—" ? C.inkSoft : colColor(cv, ci);
          const dropTarget = moving && moving.fromCol !== cv;
          return (
            <button disabled={!moving || moving.fromCol === cv} onClick={() => moving && applyMove(cv)}
              onDragOver={ev => { if (dragRef.current && dragRef.current.fromCol !== cv) ev.preventDefault(); }}
              onDrop={ev => { ev.preventDefault(); if (dragRef.current && dragRef.current.fromCol !== cv) applyMoveTo(cv, dragRef.current.id, dragRef.current.fromCol); dragRef.current = null; }}
              style={{ textAlign: "left", width: vertical ? "100%" : "auto", background: dropTarget ? C.blueSoft : "none", border: dropTarget ? `1px dashed ${C.blue}` : "none", borderRadius: 8, cursor: dropTarget ? "pointer" : "default", fontFamily: MONO, fontSize: 11, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: col, padding: vertical ? "2px 6px 8px" : "3px 8px" }}>
              {colLabel(cv)} <span style={{ color: C.inkSoft, fontWeight: 400 }}>· {count}</span>{dropTarget ? " ⤶" : ""}
            </button>
          );
        };

        return (
          <div className="grid gap-3" style={{ minWidth: 0 }}>
            {/* Primary row: only things that change WHAT you're looking at.
                Group-by first because it's the main lever, then how it's
                laid out, then the two panels pushed to the right so they
                read as settings rather than actions. */}
            {/* Two zones, not one wrapping row. Everything used to share a
                single flex-wrap container with a spacer before the buttons,
                so as soon as there were enough group-by fields to wrap, the
                buttons were carried down with them and ended up in whatever
                corner the wrap happened to land in — exactly where you would
                not look for them. The pills now wrap inside their own box
                while the buttons sit in a non-shrinking column pinned to the
                top right, so their position no longer depends on how many
                groupable fields exist. */}
            <div className="flex items-start gap-3" style={{ flexWrap: "wrap" }}>
              <div className="flex items-center gap-2 flex-wrap" style={{ flex: "1 1 auto", minWidth: 0 }}>
                <span style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.08em", textTransform: "uppercase", color: C.inkFaint }}>Group by</span>
                {groupable.map(f2 => (
                  <button key={f2.key} onClick={() => { setBoardBy(f2.key); setMoving(null); }}
                    style={{ fontFamily: FONT, fontWeight: 600, fontSize: 12, padding: "5px 12px", borderRadius: 999, cursor: "pointer", border: `1px solid ${G.key === f2.key ? C.ink : C.border}`, background: G.key === f2.key ? C.ink : "transparent", color: G.key === f2.key ? C.onInk : C.ink }}>
                    {f2.label}
                  </button>
                ))}

              </div>

              <div className="flex items-center gap-2" style={{ flex: "0 0 auto", marginLeft: "auto" }}>
                <span className="flex items-center gap-1" style={{ background: C.sunken, border: `1px solid ${C.border}`, borderRadius: 999, padding: 2 }}>
                  {[["columns", "⬒ Columns"], ["rows", "☰ Rows"]].map(([m2, label]) => (
                    <button key={m2} onClick={() => setBoardMode(m2)}
                      style={{ fontFamily: FONT, fontWeight: 600, fontSize: 11, padding: "4px 10px", borderRadius: 999, cursor: "pointer", border: "none", whiteSpace: "nowrap", background: boardMode === m2 ? C.ink : "transparent", color: boardMode === m2 ? C.onInk : C.inkSoft }}>
                      {label}
                    </button>
                  ))}
                  <button onClick={() => setDense(d => !d)} title="Smaller cards — more of the board on screen"
                    style={{ fontFamily: FONT, fontWeight: 600, fontSize: 11, padding: "4px 10px", borderRadius: 999, cursor: "pointer", border: "none", whiteSpace: "nowrap", background: dense ? C.ink : "transparent", color: dense ? C.onInk : C.inkSoft }}>
                    ▪ Compact
                  </button>
                </span>
                {[["cards", "Card fields", effShow.length], ["print", "Print", null]].map(([id, label, count]) => (
                  <button key={id} onClick={() => togglePanel(id)}
                    style={{ fontFamily: FONT, fontWeight: 600, fontSize: 12, padding: "5px 12px", borderRadius: 8, cursor: "pointer", whiteSpace: "nowrap", border: `1px solid ${panel === id ? C.ink : C.border}`, background: panel === id ? C.chalk : "transparent", color: C.ink }}>
                    {label}
                    {count != null && <span style={{ fontFamily: MONO, fontSize: 10, color: C.inkFaint, marginLeft: 5 }}>{count}</span>}
                    <span style={{ color: C.inkFaint, marginLeft: 5, fontSize: 10 }}>{panel === id ? "▴" : "▾"}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Second row carries only the moving/hint message, so it
                disappears entirely when there's nothing to say. */}
            {moving ? (
              <div className="flex items-center gap-2" style={{ fontFamily: FONT, fontSize: 12, color: C.blue, fontWeight: 600 }}>
                Moving #{entries.find(x => x.id === moving.id)?.serial} — tap a column title to place it
                <Btn kind="ghost" small onClick={() => setMoving(null)}>Cancel</Btn>
              </div>
            ) : null}

            {panel === "cards" && (
              <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 12, padding: "10px 12px" }}>
                <div style={{ fontFamily: FONT, fontSize: 12, color: C.inkSoft, marginBottom: 8 }}>
                  Choose what each card shows. Affects the board and both printouts.
                </div>
                <div className="flex items-center gap-1 flex-wrap">
                  {[...BUILTIN_CARD, ...schema.fields.filter(f => !["name", "warp", "weft", "status", "setNo"].includes(f.key)).map(f => [f.key, f.label])].map(([k, label]) => {
                    const on = effShow.includes(k);
                    return (
                      <button key={k} onClick={() => toggleShow(k)}
                        style={{ fontFamily: FONT, fontSize: 11, fontWeight: 600, padding: "3px 10px", borderRadius: 999, cursor: "pointer", border: `1px solid ${on ? C.blue : C.border}`, background: on ? C.blueSoft : "transparent", color: on ? C.blue : C.inkSoft }}>
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {panel === "print" && (
              <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 12, padding: "10px 12px" }}>
                <div className="flex items-center gap-3 flex-wrap">
                  <span className="flex items-center gap-2">
                    <span style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.08em", textTransform: "uppercase", color: C.inkFaint }}>Paper</span>
                    <span className="flex items-center gap-1" style={{ background: C.sunken, border: `1px solid ${C.border}`, borderRadius: 999, padding: 2 }}>
                      {[["portrait", "↕ Portrait"], ["landscape", "↔ Landscape"]].map(([v, label]) => (
                        <button key={v} onClick={() => setPrintOrient(v)}
                          style={{ fontFamily: MONO, fontSize: 10, padding: "4px 8px", borderRadius: 999, cursor: "pointer", border: "none", background: printOrient === v ? C.ink : "transparent", color: printOrient === v ? C.onInk : C.inkSoft }}>
                          {label}
                        </button>
                      ))}
                    </span>
                  </span>
                  <span className="flex items-center gap-2"
                    title={printFit === "multipage" ? "Spreads across as many A4 sheets as needed — full-size text, nothing dropped" : "Shrinks everything onto one A4 sheet — text gets small on a big board"}>
                    <span style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.08em", textTransform: "uppercase", color: C.inkFaint }}>Fit</span>
                    <span className="flex items-center gap-1" style={{ background: C.sunken, border: `1px solid ${C.border}`, borderRadius: 999, padding: 2 }}>
                      {[["multipage", "Multi-page"], ["onepage", "1 page"]].map(([v, label]) => (
                        <button key={v} onClick={() => setPrintFit(v)}
                          style={{ fontFamily: MONO, fontSize: 10, padding: "4px 8px", borderRadius: 999, cursor: "pointer", border: "none", background: printFit === v ? C.ink : "transparent", color: printFit === v ? C.onInk : C.inkSoft }}>
                          {label}
                        </button>
                      ))}
                    </span>
                  </span>
                  <span style={{ flex: 1 }} />
                  <Btn kind="blue" small onClick={() => {
                    const groups = cols.map((cv, ci) => ({ label: colLabel(cv) === "—" ? "Unassigned" : colLabel(cv), entries: inCol(cv) })).filter(g2 => g2.entries.length);
                    const html = buildBoardVisualPrintHTML(G.label, groups, effShow, { schema, piecesFor, orders }, { orientation: printOrient, fitMode: printFit });
                    downloadBlob("board-layout.html", "text/html", html);
                    const pages = (html.match(/page-break-after/g) || []).length;
                    setToast(printFit === "multipage"
                      ? `Board layout downloaded — ${pages} page${pages !== 1 ? "s" : ""}, full size, nothing cut off.`
                      : "Board layout downloaded — shrunk to fit one A4 sheet.");
                  }}>🖨 Print layout</Btn>
                  <Btn kind="ghost" small onClick={() => {
                    const groups = cols.map((cv, ci) => ({ label: colLabel(cv) === "—" ? "Unassigned" : colLabel(cv), entries: inCol(cv) })).filter(g2 => g2.entries.length);
                    downloadBlob("board-list.html", "text/html", buildBoardPrintHTML(G.label, groups, effShow, { schema, piecesFor, orders }));
                    setToast("Board list downloaded — grouped exactly as shown, columns follow your card fields.");
                  }}>🖨 Print as table</Btn>
                </div>
                <div style={{ fontFamily: FONT, fontSize: 11, color: C.inkFaint, marginTop: 8 }}>
                  Print layout keeps the board's look — columns, cards, colour swatches. Print as table converts it to rows.
                </div>
              </div>
            )}

            {boardMode === "columns" ? (
              <div style={{ position: "relative", minWidth: 0 }}>
                <style>{`
                  /* The thin auto-hiding overlay scrollbar is easy to miss and
                     hard to grab, especially when the board is short. Make it
                     permanent and thick enough to actually target. */
                  .boardscroll { scrollbar-width: auto; scrollbar-color: ${C.border} transparent; }
                  .boardscroll::-webkit-scrollbar { height: 12px; -webkit-appearance: none; }
                  .boardscroll::-webkit-scrollbar-track { background: ${C.sunken}; border-radius: 999px; }
                  .boardscroll::-webkit-scrollbar-thumb { background: ${C.border}; border-radius: 999px; border: 3px solid ${C.sunken}; }
                  .boardscroll::-webkit-scrollbar-thumb:hover { background: ${C.inkFaint}; }
                `}</style>
                {[["left", scrollState.left, -1, "‹"], ["right", scrollState.right, 1, "›"]].map(([side, show, dir, glyph]) => show ? (
                  <button key={side} onClick={() => nudge(dir)} aria-label={`Scroll ${side}`}
                    style={{ position: "absolute", [side]: 2, top: "38%", zIndex: 3, width: 28, height: 44, borderRadius: 8, cursor: "pointer",
                      border: `1px solid ${C.border}`, background: C.panel, color: C.ink, fontSize: 17, lineHeight: 1, boxShadow: "0 2px 8px rgba(0,0,0,0.14)" }}>
                    {glyph}
                  </button>
                ) : null)}
                <div className="boardscroll" ref={scrollRef}
                  style={{ display: "flex", gap: 10, overflowX: "auto", alignItems: "flex-start", paddingBottom: 8, scrollBehavior: "smooth", minWidth: 0, maxWidth: "100%" }}>
                {cols.map((cv, ci) => {
                  const list = inCol(cv);
                  if (cv === "—" && !list.length) return null;
                  return (
                    <div key={cv} style={{ minWidth: 190, maxWidth: 220, flexShrink: 0, background: C.panel, border: `1px solid ${C.border}`, borderTop: `3px solid ${cv === "—" ? C.inkSoft : colColor(cv, ci)}`, borderRadius: 12, padding: 8 }}>
                      <ColHeader cv={cv} ci={ci} count={list.length} vertical />
                      <div className="grid gap-6" style={{ gap: 6 }}>
                        {list.map(e => <Card key={e.id} e={e} cv={cv} />)}
                        {!list.length && <div style={{ fontFamily: FONT, fontSize: 12, color: C.inkSoft, padding: 6 }}>none</div>}
                        <button onClick={() => addCardTo(cv)} style={{ textAlign: "left", background: "none", border: `1px dashed ${C.border}`, borderRadius: 8, padding: "6px 9px", fontFamily: FONT, fontSize: 12, color: C.inkSoft, cursor: "pointer" }}>+ Add card</button>
                      </div>
                    </div>
                  );
                })}
                </div>
              </div>
            ) : (
              // Rows mode: scroll DOWN instead of sideways — the read that
              // actually works once there are dozens of groups (e.g. 40 sets).
              <div className="grid gap-2">
                {cols.map((cv, ci) => {
                  const list = inCol(cv);
                  if (cv === "—" && !list.length) return null;
                  const collapsed = collapsedRows.has(cv);
                  return (
                    <div key={cv} style={{ background: C.panel, border: `1px solid ${C.border}`, borderLeft: `3px solid ${cv === "—" ? C.inkSoft : colColor(cv, ci)}`, borderRadius: 10, padding: "8px 10px" }}>
                      <div className="flex items-center gap-2">
                        <button onClick={() => toggleCollapsed(cv)} style={{ background: "none", border: "none", cursor: "pointer", color: C.inkSoft, fontSize: 11, padding: "2px 4px" }}>{collapsed ? "▸" : "▾"}</button>
                        <ColHeader cv={cv} ci={ci} count={list.length} />
                      </div>
                      {!collapsed && (
                        <div className="flex flex-wrap gap-2" style={{ marginTop: 6 }}>
                          {list.map(e => <Card key={e.id} e={e} cv={cv} compact />)}
                          {!list.length && <div style={{ fontFamily: FONT, fontSize: 12, color: C.inkSoft, padding: 6 }}>none</div>}
                          <button onClick={() => addCardTo(cv)} style={{ background: "none", border: `1px dashed ${C.border}`, borderRadius: 8, padding: "6px 9px", fontFamily: FONT, fontSize: 12, color: C.inkSoft, cursor: "pointer", alignSelf: "flex-start" }}>+ Add card</button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
}

export function WallView({ entries, setDrawerId }) {
  return (
        <div className="grid gap-3">
          <div style={{ fontFamily: FONT, fontSize: 12, color: C.inkSoft }}>The collection's cloth at a glance — every garment's warp and weft as one wall. Tap a swatch to view or edit it.</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(128px, 1fr))", gap: 12 }}>
            {[...entries].sort((a2, b2) => ((parseFloat(a2.setNo) || 999) - (parseFloat(b2.setNo) || 999)) || ((a2.serial || 0) - (b2.serial || 0))).map(e => (
              <button key={e.id} onClick={() => setDrawerId(e.id)}
                style={{ background: "none", border: "none", cursor: "pointer", padding: 0, textAlign: "left", display: "grid", gap: 4 }}>
                <WallChip warp={e.warp} weft={e.weft} />
                <div style={{ fontFamily: MONO, fontSize: 10, color: C.inkSoft, lineHeight: 1.3 }}>
                  #{e.serial} <span style={{ color: C.ink }}>{e.name || "unnamed"}</span>{e.setNo ? ` · s${e.setNo}` : ""}
                </div>
              </button>
            ))}
          </div>
          {!entries.length && <div style={{ fontFamily: FONT, fontSize: 13, color: C.inkSoft }}>{totalCount ? "No garments match the current filters." : "No garments yet."}</div>}
        </div>
  );
}

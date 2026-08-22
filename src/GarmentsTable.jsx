import { useState } from "react";
import { C, FONT, MONO, hexToRgba } from "./theme.js";
import { Btn, Field, inputStyle } from "./ui.jsx";
import { downloadBlob } from "./exports.js";
import { callAI } from "./ai.js";
import { sGet } from "./storage.js";
import { STATUS_COLORS } from "./dbShared.jsx";
import { ReportsPanel, buildWorkOrderHTML, buildTechPackHTML, buildListPrintHTML } from "./Reports.jsx";

/* ============================================================
   GarmentsTable — the spreadsheet-flavoured view: search/filter,
   bulk edit, Smart-paste import, Vendors, Manage fields, and the
   table itself. Split out of Database.jsx; the shell still owns
   all state (including cell editing via renderCell, passed in as
   a prop) so behaviour is unchanged from the pre-split file.
   ============================================================ */

function parseCandidates(text, garmentTypes) {
  const typeAlts = garmentTypes.flatMap(t => {
    const alts = [t];
    if (t.toLowerCase() === "kurta") alts.push("K");
    if (t.toLowerCase() === "pant") alts.push("P");
    return alts;
  }).sort((a, b) => b.length - a.length).map(t => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const typeRe = typeAlts.join("|");
  const re = new RegExp(
    `([A-Za-z][A-Za-z.&']*(?:\\s+[A-Za-z][A-Za-z.&']*){0,4}?)\\s+(${typeRe})\\b\\s+(\\d+[-–]?[A-Za-z]?)-?\\s*(\\d+)?`,
    "g"
  );
  const typeCanon = {};
  garmentTypes.forEach(t => { typeCanon[t.toLowerCase()] = t; typeCanon[t[0].toLowerCase()] = t; });
  typeCanon["k"] = garmentTypes.find(t => t.toLowerCase() === "kurta") || "Kurta";
  typeCanon["p"] = garmentTypes.find(t => t.toLowerCase() === "pant") || "Pant";

  const out = [];
  let m;
  while ((m = re.exec(text))) {
    const [, name, typeTok, patNo, setNo] = m;
    out.push({
      name: name.trim(),
      garmentTypes: [typeCanon[typeTok.toLowerCase()] || typeTok],
      patternNo: patNo.replace(/-$/, ""),
      setNo: setNo || "",
      _raw: m[0].trim(),
    });
  }
  return out;
}

// Defensive parse for AI JSON replies: strip code fences, take the outermost
// [...] window, then parse. AI output is never trusted blindly — whatever
// comes back still goes through the same human review grid before saving.

function extractJsonArray(text) {
  const stripped = text.replace(/```[a-z]*\n?/gi, "").replace(/```/g, "");
  const a = stripped.indexOf("["), b = stripped.lastIndexOf("]");
  if (a < 0 || b <= a) throw new Error("no JSON array in reply");
  return JSON.parse(stripped.slice(a, b + 1));
}

function ImportPanel({ schema, onImport, onClose }) {
  const [raw, setRaw] = useState("");
  const [rows, setRows] = useState(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [err, setErr] = useState("");

  const aiParse = async () => {
    setAiBusy(true); setErr("");
    try {
      const prov = (await sGet("ai-settings"))?.provider || "claude";
      const prompt = `Parse this handwritten textile-studio inventory into JSON. Each entry is a garment: {"name": string, "garmentType": one of [${schema.garmentTypes.join(", ")}], "garmentNo": string, "setNo": string or ""}. Notes: "K" means Kurta, "P" means Pant. The number right after the name (like "1-C" or "9") is garmentNo; a second trailing number (if present) is setNo. Return ONLY a JSON array, no commentary.\n\nDATA:\n` + raw;
      const text = await callAI(prov, null, prompt);
      const arr = extractJsonArray(text);
      setRows(arr.map(r => ({
        ...newEntry(),
        name: String(r.name || "").trim(),
        garmentTypes: schema.garmentTypes.includes(r.garmentType) ? [r.garmentType] : [],
        patternNo: String(r.garmentNo || "").trim(),
        setNo: String(r.setNo || "").trim(),
        _include: true,
      })));
    } catch (e) { setErr("AI parse failed: " + (e.message || "unknown") + " — try the offline Parse instead."); }
    setAiBusy(false);
  };

  const parse = () => setRows(parseCandidates(raw, schema.garmentTypes).map(r => ({ ...newEntry(), ...r, _include: true })));

  const patchRow = (i, patch) => setRows(rs => rs.map((r, j) => j === i ? { ...r, ...patch } : r));

  return (
    <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 14, padding: 20 }} className="grid gap-4">
      <div className="flex items-center justify-between">
        <div style={{ fontFamily: FONT, fontWeight: 700, fontSize: 16, color: C.ink }}>Smart paste import</div>
        <Btn kind="ghost" small onClick={onClose}>Close</Btn>
      </div>
      {!rows ? (
        <>
          <div style={{ fontFamily: FONT, fontSize: 13, color: C.inkSoft }}>
            Paste your existing text below. This is a <b>best-effort</b> starting point, not a guaranteed-accurate parse —
            you'll review and correct every row before anything is saved.
          </div>
          <textarea value={raw} onChange={e => setRaw(e.target.value)} rows={8}
            placeholder="Paste your garment/pattern data here…" style={{ ...inputStyle, fontFamily: MONO, fontSize: 12 }} />
          {err && <div style={{ fontFamily: FONT, fontSize: 12, color: C.mark }}>{err}</div>}
          <div className="flex justify-end gap-2">
            <Btn kind="ghost" onClick={parse} disabled={!raw.trim() || aiBusy}>Parse (offline)</Btn>
            <Btn kind="gold" onClick={aiParse} disabled={!raw.trim() || aiBusy}>{aiBusy ? "Asking AI…" : "✦ Parse with AI"}</Btn>
          </div>
        </>
      ) : (
        <>
          <div style={{ fontFamily: FONT, fontSize: 13, color: C.inkSoft }}>
            Found {rows.length} candidate row{rows.length !== 1 ? "s" : ""}. Fix anything wrong, uncheck anything bogus, add
            rows the parser missed, then import. Nothing is saved yet.
          </div>
          <div style={{ maxHeight: 420, overflowY: "auto" }} className="grid gap-2">
            {rows.map((r, i) => (
              <div key={i} className="grid gap-2 items-center" style={{ gridTemplateColumns: "auto 1.4fr 1fr 0.8fr 0.8fr", padding: "6px 0", borderBottom: `1px solid ${C.border}` }}>
                <input type="checkbox" checked={r._include} onChange={e => patchRow(i, { _include: e.target.checked })} />
                <input value={r.name} onChange={e => patchRow(i, { name: e.target.value })} style={{ ...inputStyle, padding: "5px 8px", fontSize: 13 }} placeholder="Name" />
                <select value={r.garmentTypes[0] || ""} onChange={e => patchRow(i, { garmentTypes: [e.target.value] })} style={{ ...inputStyle, padding: "5px 8px", fontSize: 13 }}>
                  <option value="">—</option>
                  {schema.garmentTypes.map(t => <option key={t} value={t}>{t}</option>)}
                </select>
                <input value={r.patternNo} onChange={e => patchRow(i, { patternNo: e.target.value })} style={{ ...inputStyle, padding: "5px 8px", fontSize: 13 }} placeholder="Pattern #" />
                <input value={r.setNo} onChange={e => patchRow(i, { setNo: e.target.value })} style={{ ...inputStyle, padding: "5px 8px", fontSize: 13 }} placeholder="Set #" />
              </div>
            ))}
          </div>
          <div className="flex items-center justify-between">
            <Btn kind="ghost" small onClick={() => setRows(rs => [...rs, { ...newEntry(), _include: true }])}>+ Add row</Btn>
            <div className="flex gap-2">
              <Btn kind="ghost" small onClick={() => setRows(null)}>Back to paste</Btn>
              <Btn kind="blue" onClick={() => onImport(rows.filter(r => r._include))}>
                Import {rows.filter(r => r._include).length} row{rows.filter(r => r._include).length !== 1 ? "s" : ""}
              </Btn>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/* ---------- swatch sheet export ---------- */

// Default column widths in px, by field type. Sized so a full set of visible
// fields lands near ~1500px — a 13" laptop viewport — rather than forcing a
// horizontal scroll before the user has touched anything. Measured: the
// first pass at these totalled 1870px across 11 fields, which scrolled on
// most screens out of the box. Only used until the user drags a column;
// after that their width wins and is remembered.
const DEFAULT_W = { text: 130, select: 112, multiselect: 124, date: 116, dates: 118, warp: 104, weft: 150, order: 122, group: 112, color: 80, number: 88 };
const NAME_W = 190;    // the row's title column — wider than a generic text field
const CHECK_W = 38;
const SERIAL_W = 58;
const ACTIONS_W = 112; // tech pack / weave import / duplicate / delete icons
const MIN_W = 56;      // narrower than this and the header label is unreadable

function colWidthFor(f, colWidths) {
  const set = colWidths && colWidths[f.key];
  if (set) return set;
  if (f.key === "name") return NAME_W;
  return DEFAULT_W[f.type] || 150;
}

export function GarmentsTable({
entries, schema, saveSchema, orders, saveEntries, deleteEntry, deleteEntries, duplicateEntry,
  piecesFor, motifsFor, designsFor, renderCell, addRow, importRows, clickSort, addField,
  toggleFieldVisible, removeCustomField, moveField, setNos,
  q, fType, fVendor, groupBySet, setGroupBySet, dense, setDense,
  sortKey, sortDir, stageFilter, setStageFilter, shownEntries,
  selected, setSelected, bulkArm, setBulkArm, bulkField, setBulkField, bulkVal, setBulkVal,
  showImport, setShowImport, showVendors, showReports, showFields,
  sinceDate,
  vendorMeta, saveVendorMeta, newVendor, setNewVendor,
  reportVendor, setReportVendor, reportSet, setReportSet,
  newFieldName, setNewFieldName, newFieldType, setNewFieldType, newFieldOpts, setNewFieldOpts,
  motifData, setDbView, setToast, colourUpdates, setColourUpdates,
  fieldsPanelRef,
  weaveDesigns, importWeaveExchange, weaveDesignFor,
}) {
  const SORTABLE = ["serial", "name", "garmentTypes", "patternNo", "setNo", "vendor", "status", "dates"];
  const visibleFields = schema.fields.filter(f => f.visible);

  // Column resizing. The in-progress width lives in local state and is only
  // written to the schema on pointerup — committing per pointermove would
  // persist a whole schema object dozens of times a second, which is the same
  // write-amplification mistake the per-keystroke cell editor made.
  const [drag, setDrag] = useState(null); // { key, startX, startW, w }
  const colWidths = schema.colWidths || {};
  const widthOf = (f) => (drag && drag.key === f.key ? drag.w : colWidthFor(f, colWidths));

  const startResize = (e, f) => {
    // Stop the header's sort handler from firing: a drag starting on the grip
    // is a resize, never a sort.
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startW = colWidthFor(f, colWidths);
    setDrag({ key: f.key, startX, startW, w: startW });
    const move = (ev) => setDrag(d => d && ({ ...d, w: Math.max(MIN_W, startW + (ev.clientX - startX)) }));
    const up = (ev) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      const final = Math.max(MIN_W, startW + (ev.clientX - startX));
      setDrag(null);
      if (final !== startW) saveSchema({ ...schema, colWidths: { ...colWidths, [f.key]: final } });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  // Double-click a grip to drop that column back to its default width.
  const resetOne = (e, f) => {
    e.preventDefault(); e.stopPropagation();
    if (!colWidths[f.key]) return;
    const next = { ...colWidths };
    delete next[f.key];
    saveSchema({ ...schema, colWidths: next });
  };

  return (
    <>
      {colourUpdates.length > 0 && (
        <div className="flex items-center gap-3 flex-wrap" style={{ background: "#F6EEFB", border: "1px solid #B15FBD", borderRadius: 10, padding: "10px 14px" }}>
          <span style={{ fontFamily: FONT, fontSize: 13, color: C.ink }}>
            ✦ <b>{colourUpdates.length}</b> garment{colourUpdates.length !== 1 ? "s have" : " has"} newer motif colours than the weft stored here.
          </span>
          <Btn kind="gold" small onClick={() => {
            const map = new Map(colourUpdates.map(u => [u.id, u.colors]));
            saveEntries(entries.map(en => map.has(en.id) ? { ...en, weft: map.get(en.id).slice(0, 6).map(c => ({ type: "", color: c })) } : en));
            setColourUpdates([]);
            setToast("Motif colours applied.");
          }}>Apply motif colours</Btn>
          <Btn kind="ghost" small onClick={() => setColourUpdates([])}>Dismiss</Btn>
        </div>
      )}
      {(() => {
        const stages = schema.statuses;
        const lastStage = stages[stages.length - 1];
        const today = new Date().toISOString().slice(0, 10);
        const dueG = entries.filter(e => e.followUpDate && e.followUpDate <= today && e.status !== lastStage)
          .map(e => ({ key: "g" + e.id, label: e.name || "unnamed", vendor: e.vendor, date: e.followUpDate }));
        const dueO = orders.filter(o => o.followUpDate && o.followUpDate <= today && o.status !== "Received")
          .map(o => ({ key: "o" + o.id, label: ("ORD-" + o.serial + " " + (o.name || "")).trim() + " (order)", vendor: o.vendor, date: o.followUpDate }));
        const due = [...dueO, ...dueG];
        const filtered = shownEntries.length !== entries.length;
        return (
          <div className="grid gap-3">
            {/* Stage pills and the view controls share one row now. They were
                two separate bands, and with the header, tab bar and filter bar
                above them that put five stacked strips between the page title
                and the first row of data — most of a laptop fold spent on
                chrome. The standing stats block that sat here ("109 garments ·
                49 sets · 2 patterns linked · 5 motifs · synced …") is gone:
                the same garment and set counts already appear beside the
                Database title and on the tab, so it was the third printing of
                the same two numbers. The parts that were NOT duplicated —
                patterns linked and motif sync — moved to the Dashboard, which
                is where standing totals belong. */}
            <div className="flex gap-2 flex-wrap items-center">
              {stages.map((st, si) => {
                const n = entries.filter(e => e.status === st).length;
                const col = STATUS_COLORS[si % STATUS_COLORS.length];
                const active = stageFilter === st;
                // An empty stage is worth seeing — it says the pipeline is
                // clear there — but at full weight four zeroes crowded out
                // the two stages that actually had work in them.
                const empty = n === 0 && !active;
                return (
                  <button key={st} onClick={() => setStageFilter(active ? null : st)}
                    title={active ? "Show all stages" : n ? "Filter to this stage" : `No garments at ${st}`}
                    style={{ fontFamily: FONT, cursor: "pointer", display: "flex", alignItems: "center", gap: 6, padding: "5px 11px", borderRadius: 999, border: `1px solid ${active ? col : C.border}`, background: active ? hexToRgba(col, 0.12) : C.panel, opacity: empty ? 0.5 : 1 }}>
                    <span style={{ fontFamily: MONO, fontSize: 14, fontWeight: 700, color: empty ? C.inkFaint : col, lineHeight: 1 }}>{n}</span>
                    <span style={{ fontSize: 11, color: C.inkSoft }}>{st}</span>
                  </button>
                );
              })}
              {stageFilter && (
                <button onClick={() => setStageFilter(null)}
                  style={{ fontFamily: FONT, fontSize: 11, color: C.blue, background: "none", border: "none", cursor: "pointer", textDecoration: "underline" }}>clear</button>
              )}

              <div style={{ flex: 1, minWidth: 12 }} />

              <label className="flex items-center gap-2" style={{ fontFamily: FONT, fontSize: 13, color: C.ink }}>
                <input type="checkbox" checked={groupBySet} onChange={e => setGroupBySet(e.target.checked)} />
                Group by set
              </label>
              <label className="flex items-center gap-2" style={{ fontFamily: FONT, fontSize: 13, color: C.ink }} title="Smaller rows — more data on screen at once">
                <input type="checkbox" checked={dense} onChange={e => setDense(e.target.checked)} />
                Compact
              </label>
              {/* Only worth saying when it differs from the total; otherwise
                  it repeated the number already on the tab. */}
              {filtered && (
                <span style={{ fontFamily: MONO, fontSize: 11, color: C.blue }}>{shownEntries.length} of {entries.length}</span>
              )}
              <Btn kind="ghost" small disabled={!shownEntries.length} onClick={() => {
                const parts = [];
                if (stageFilter) parts.push("Stage: " + stageFilter);
                if (fType) parts.push("Type: " + fType);
                if (fVendor) parts.push("Vendor: " + fVendor);
                if (q) parts.push(`Search: "${q}"`);
                if (sinceDate) parts.push("Changed since " + sinceDate);
                const desc = parts.join(" · ");
                downloadBlob("garment-list.html", "text/html", buildListPrintHTML(shownEntries, "Garment list" + (desc ? " — " + desc : ""), desc));
                setToast("Print-ready list downloaded — open it and print, or Save as PDF.");
              }}>🖨 Print{filtered ? ` (${shownEntries.length})` : ""}</Btn>
            </div>
            {due.length > 0 && (
              <button onClick={() => setDbView("dashboard")}
                style={{ textAlign: "left", width: "fit-content", background: hexToRgba(C.mark, 0.12), border: `1px solid ${C.mark}`, borderRadius: 999, padding: "6px 14px", fontFamily: FONT, fontSize: 12, fontWeight: 700, color: C.mark, cursor: "pointer" }}>
                ⚠ {due.length} follow-up{due.length !== 1 ? "s" : ""} due — see Dashboard
              </button>
            )}
          </div>
        );
      })()}

      {selected.size > 0 && (
        <div className="flex items-center gap-3 flex-wrap" style={{ background: C.blueSoft, border: `1px solid ${C.blue}`, borderRadius: 10, padding: "10px 14px" }}>
          <span style={{ fontFamily: FONT, fontSize: 13, fontWeight: 700, color: C.ink }}>{selected.size} selected</span>
          <select defaultValue="" onChange={e => { const v2 = e.target.value; if (!v2) return; saveEntries(entries.map(x => selected.has(x.id) ? { ...x, vendor: v2 } : x)); e.target.value = ""; setToast(`Vendor set on ${selected.size} garments.`); }}
            style={{ ...inputStyle, width: "auto", padding: "6px 8px", fontSize: 13 }}>
            <option value="">Set vendor…</option>
            {schema.vendors.map(v2 => <option key={v2} value={v2}>{v2}</option>)}
          </select>
          <select defaultValue="" onChange={e => { const v2 = e.target.value; if (!v2) return; saveEntries(entries.map(x => selected.has(x.id) ? { ...x, status: v2 } : x)); e.target.value = ""; setToast(`Stage set on ${selected.size} garments.`); }}
            style={{ ...inputStyle, width: "auto", padding: "6px 8px", fontSize: 13 }}>
            <option value="">Set stage…</option>
            {schema.statuses.map(v2 => <option key={v2} value={v2}>{v2}</option>)}
          </select>
          <span className="flex items-center gap-1 flex-wrap">
            <select value={bulkField} onChange={e => { setBulkField(e.target.value); setBulkVal(""); }} style={{ ...inputStyle, width: "auto", padding: "6px 8px", fontSize: 13 }}>
              <option value="">Set any field…</option>
              {schema.fields.filter(f2 => ["text", "select", "multiselect", "color", "date"].includes(f2.type) && f2.key !== "name").map(f2 => <option key={f2.key} value={f2.key}>{f2.label}</option>)}
            </select>
            {bulkField && (() => {
              const f2 = schema.fields.find(x => x.key === bulkField);
              if (!f2) return null;
              const opts = f2.optionsKey ? (schema[f2.optionsKey] || []) : (f2.options || null);
              return (
                <>
                  {opts ? (
                    <select value={bulkVal} onChange={e => setBulkVal(e.target.value)} style={{ ...inputStyle, width: "auto", padding: "6px 8px", fontSize: 13 }}>
                      <option value="">value…</option>
                      {opts.map(o3 => <option key={o3} value={o3}>{o3}</option>)}
                    </select>
                  ) : f2.type === "color" ? (
                    <input type="color" value={bulkVal || "#D8CBB0"} onChange={e => setBulkVal(e.target.value)} style={{ width: 34, height: 30, border: `1px solid ${C.border}`, borderRadius: 6, padding: 1, background: "#fff" }} />
                  ) : f2.type === "date" ? (
                    <input type="date" value={bulkVal} onChange={e => setBulkVal(e.target.value)} style={{ ...inputStyle, width: 150, padding: "6px 8px", fontSize: 13 }} />
                  ) : (
                    <input value={bulkVal} onChange={e => setBulkVal(e.target.value)} placeholder="value" style={{ ...inputStyle, width: 130, padding: "6px 8px", fontSize: 13 }} />
                  )}
                  <Btn kind="blue" small disabled={!bulkVal} onClick={() => {
                    saveEntries(entries.map(x => {
                      if (!selected.has(x.id)) return x;
                      if (f2.core) return { ...x, [f2.key]: f2.type === "multiselect" ? [bulkVal] : bulkVal };
                      return { ...x, custom: { ...(x.custom || {}), [f2.key]: bulkVal } };
                    }));
                    setToast(`${f2.label} set on ${selected.size} garment${selected.size !== 1 ? "s" : ""}${f2.type === "multiselect" ? " (their type list was replaced with this one value)" : ""}.`);
                  }}>Apply</Btn>
                </>
              );
            })()}
          </span>
          <div className="flex-1" />
          {!bulkArm
            ? <Btn kind="danger" small onClick={() => setBulkArm(true)}>Delete selected</Btn>
            : <>
                <Btn kind="ghost" small onClick={() => setBulkArm(false)}>Keep</Btn>
                {/* Goes through deleteEntries (not a raw saveEntries filter) so a bulk
                    delete lands in the trash and stays undoable, same as a single row. */}
                <Btn kind="danger" small onClick={() => { deleteEntries([...selected]); setSelected(new Set()); setBulkArm(false); }}>Delete {selected.size}</Btn>
              </>}
          <Btn kind="ghost" small onClick={() => { setSelected(new Set()); setBulkArm(false); }}>Clear</Btn>
        </div>
      )}

      {showImport && <ImportPanel schema={schema} onImport={importRows} onClose={() => setShowImport(false)} />}

      {showVendors && (
        <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 14, padding: 20 }} className="grid gap-3">
          <div style={{ fontFamily: FONT, fontWeight: 700, fontSize: 15, color: C.ink }}>Vendors</div>
          {schema.vendors.length === 0 && <div style={{ fontFamily: FONT, fontSize: 13, color: C.inkSoft }}>No vendors yet — add one below, then assign garments to it in the table.</div>}
          {schema.vendors.map(name => {
            const count = entries.filter(e => e.vendor === name).length;
            const meta = vendorMeta[name] || {};
            return (
              <div key={name} className="grid gap-2 items-center" style={{ gridTemplateColumns: "1fr 1.2fr 1.6fr auto auto", padding: "4px 0", borderBottom: `1px solid ${C.border}` }}>
                <div style={{ fontFamily: FONT, fontWeight: 600, fontSize: 13, color: C.ink }}>
                  {name} <span style={{ fontFamily: MONO, fontSize: 10, color: C.blue }}>{count}</span>
                </div>
                <input defaultValue={meta.contact || ""} placeholder="contact / phone"
                  onBlur={e => saveVendorMeta({ ...vendorMeta, [name]: { ...meta, contact: e.target.value } })}
                  style={{ ...inputStyle, padding: "5px 8px", fontSize: 12 }} />
                <input defaultValue={meta.notes || ""} placeholder="specialty, terms, notes"
                  onBlur={e => saveVendorMeta({ ...vendorMeta, [name]: { ...meta, notes: e.target.value } })}
                  style={{ ...inputStyle, padding: "5px 8px", fontSize: 12 }} />
                <Btn kind="ghost" small disabled={!count} onClick={() => {
                  downloadBlob(`work-order-${name}.html`, "text/html", buildWorkOrderHTML(name, vendorMeta[name], entries.filter(e => e.vendor === name), piecesFor));
                  setToast(`Work order for ${name} downloaded — open and print.`);
                }}>📄 Order</Btn>
                <Btn kind="danger" small disabled={count > 0}
                  onClick={() => saveSchema({ ...schema, vendors: schema.vendors.filter(v => v !== name) })}
                  style={{ opacity: count > 0 ? 0.35 : 1 }}>✕</Btn>
              </div>
            );
          })}
          <div className="flex items-center gap-2">
            <input value={newVendor} onChange={e => setNewVendor(e.target.value)} placeholder="New vendor name"
              style={{ ...inputStyle, maxWidth: 220, padding: "6px 10px", fontSize: 13 }} />
            <Btn kind="blue" small disabled={!newVendor.trim() || schema.vendors.includes(newVendor.trim())}
              onClick={() => { saveSchema({ ...schema, vendors: [...schema.vendors, newVendor.trim()] }); setNewVendor(""); }}>+ Add vendor</Btn>
            <span style={{ fontFamily: FONT, fontSize: 11, color: C.inkSoft }}>A vendor with assigned garments can't be deleted — reassign them first.</span>
          </div>
        </div>
      )}

      {showReports && (
        <ReportsPanel schema={schema} entries={entries} orders={orders} vendorMeta={vendorMeta}
          piecesFor={piecesFor} setNos={setNos} reportVendor={reportVendor} setReportVendor={setReportVendor}
          reportSet={reportSet} setReportSet={setReportSet} setToast={setToast} />
      )}

      {showFields && (
        <div ref={fieldsPanelRef} style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 14, padding: 20 }} className="grid gap-4">
          <div style={{ fontFamily: FONT, fontWeight: 700, fontSize: 15, color: C.ink }}>Fields <span style={{ fontFamily: FONT, fontWeight: 400, fontSize: 11, color: C.inkSoft }}>· tap outside to close</span></div>
          <div style={{ fontFamily: FONT, fontSize: 11, color: C.inkSoft, marginTop: -8, maxWidth: 560 }}>
            Garment No. = the garment's serial number (the number on its physical patterns). A Set is one outfit — e.g. kurta #1 + pant #9 = a 2-pc set. Patterns link per garment; the set view totals the outfit.
          </div>
          <div className="grid gap-1">
            {schema.fields.map((f, i) => (
              <div key={f.key} className="flex items-center gap-2" style={{ padding: "4px 0" }}>
                <Btn kind="ghost" small style={{ padding: "2px 7px" }} disabled={i === 0} onClick={() => moveField(f.key, -1)}>↑</Btn>
                <Btn kind="ghost" small style={{ padding: "2px 7px" }} disabled={i === schema.fields.length - 1} onClick={() => moveField(f.key, 1)}>↓</Btn>
                <label className="flex items-center gap-2 flex-1" style={{ fontFamily: FONT, fontSize: 13, color: C.ink }}>
                  <input type="checkbox" checked={f.visible} onChange={() => toggleFieldVisible(f.key)} />
                  <input defaultValue={f.label} title="Rename this column — display only, your data and app links are untouched"
                    onBlur={e => { const nl = e.target.value.trim(); if (nl && nl !== f.label) saveSchema({ ...schema, fields: schema.fields.map(x => x.key === f.key ? { ...x, label: nl } : x) }); }}
                    style={{ ...inputStyle, width: 150, padding: "4px 8px", fontSize: 13 }} />
                  <span style={{ fontFamily: MONO, fontSize: 10, color: C.inkSoft }}>({f.type}{f.core ? ", built-in" : ""})</span>
                  {f.type === "multiselect" && (
                    <label className="flex items-center gap-1" style={{ fontFamily: FONT, fontSize: 11, color: C.inkSoft }}
                      title="Off (default): a clean single dropdown. On: checkboxes, a garment can hold several values. Values already stored are never lost either way.">
                      <input type="checkbox" checked={f.multi === true}
                        onChange={() => saveSchema({ ...schema, fields: schema.fields.map(x => x.key === f.key ? { ...x, multi: !(x.multi === true) } : x) })} />
                      allow multiple
                    </label>
                  )}
                  {(f.type === "select" || f.type === "multiselect") && (f.optionsKey || !f.core) && (
                    <input key={(f.optionsKey ? (schema[f.optionsKey] || []) : (f.options || [])).join("|")}
                      defaultValue={(f.optionsKey ? (schema[f.optionsKey] || []) : (f.options || [])).join(", ")}
                      title="Options, comma-separated. Renaming an option does NOT rewrite rows already using the old name — those keep their value."
                      placeholder="options, comma-separated"
                      onBlur={e => {
                        const opts = e.target.value.split(",").map(s => s.trim()).filter(Boolean);
                        if (f.optionsKey) saveSchema({ ...schema, [f.optionsKey]: opts });
                        else saveSchema({ ...schema, fields: schema.fields.map(x => x.key === f.key ? { ...x, options: opts } : x) });
                      }}
                      style={{ ...inputStyle, flex: 1, minWidth: 160, padding: "4px 8px", fontSize: 12 }} />
                  )}
                </label>
                {!f.core && <Btn kind="danger" small onClick={() => removeCustomField(f.key)}>Remove</Btn>}
              </div>
            ))}
          </div>
          <div className="flex items-end gap-2" style={{ borderTop: `1px solid ${C.border}`, paddingTop: 14 }}>
            <Field label="New field name">
              <input value={newFieldName} onChange={e => setNewFieldName(e.target.value)} style={inputStyle} placeholder="e.g. Order date" />
            </Field>
            <select value={newFieldType} onChange={e => setNewFieldType(e.target.value)} style={{ ...inputStyle, width: "auto" }}>
              <option value="text">Text</option>
              <option value="color">Colour</option>
              <option value="date">Date</option>
              <option value="select">Dropdown</option>
            </select>
            {newFieldType === "select" && (
              <input value={newFieldOpts} onChange={e => setNewFieldOpts(e.target.value)}
                placeholder="options, comma-separated — e.g. Plain, Twill, Satin"
                style={{ ...inputStyle, minWidth: 220 }} />
            )}
            <Btn kind="blue" small onClick={addField}>Add field</Btn>
          </div>
          <div className="flex items-center gap-3 flex-wrap" style={{ fontFamily: FONT, fontSize: 12, color: C.inkSoft }}>
            <span style={{ flex: 1, minWidth: 260 }}>
              Hiding a field keeps its data — nothing is deleted, it just stops showing in the table. Only custom fields can be removed outright.
              Drag the right edge of any column header to resize it; double-click that edge to reset one column.
            </span>
            {Object.keys(schema.colWidths || {}).length > 0 && (
              <Btn kind="ghost" small onClick={() => saveSchema({ ...schema, colWidths: {} })}>
                Reset column widths
              </Btn>
            )}
          </div>

        </div>
      )}

      {entries.length === 0 && !showImport ? (
        <div style={{ border: `2px dashed ${C.border}`, borderRadius: 14, padding: 50, textAlign: "center", background: C.panel }}>
          <div style={{ fontFamily: FONT, fontSize: 15, fontWeight: 600, color: C.ink }}>No garments yet — add one to start linking patterns and motifs.</div>
          <div style={{ fontFamily: FONT, fontSize: 13, color: C.inkSoft, marginTop: 6, marginBottom: 16 }}>
            Bring in what you already have with Smart paste import, or add sets one at a time.
          </div>
          <div className="flex gap-2 justify-center">
            <Btn kind="blue" onClick={() => setShowImport(true)}>⬆ Smart paste import</Btn>
            <Btn kind="ghost" onClick={addRow}>+ Add set manually</Btn>
          </div>
        </div>
      ) : (
        <div className={dense ? "dbdense" : ""} style={{ overflowX: "auto", minWidth: 0, maxWidth: "100%", background: C.panel, border: `1px solid ${C.border}`, borderRadius: 14, cursor: drag ? "col-resize" : undefined }}>
          {/* table-layout: fixed makes the colgroup widths authoritative — with
              the default `auto` the browser re-derives every column from its
              content and a dragged width would be ignored. It also fixes the
              related complaint that rows were oddly tall: with auto layout one
              long unbroken string could claim most of the row's width and
              squeeze every other column into a narrow, deep column of wrapped
              text. Fixed widths plus overflowWrap on the cells means content
              wraps within its own column and the row grows to fit the tallest
              one — which is the auto-fit behaviour that was wanted. */}
          <table style={{ borderCollapse: "collapse", width: "100%", tableLayout: "fixed" }}>
            <colgroup>
              <col style={{ width: CHECK_W }} />
              <col style={{ width: SERIAL_W }} />
              {visibleFields.map(f => <col key={f.key} style={{ width: widthOf(f) }} />)}
              <col style={{ width: ACTIONS_W }} />
            </colgroup>
            <thead>
              <tr>
                <th style={{ padding: "12px 6px 12px 14px", borderBottom: `1px solid ${C.border}`, position: "sticky", top: 0, background: C.panel, zIndex: 1 }}>
                  <input type="checkbox"
                    checked={shownEntries.length > 0 && shownEntries.every(e => selected.has(e.id))}
                    onChange={e => setSelected(e.target.checked ? new Set(shownEntries.map(x => x.id)) : new Set())} />
                </th>
                <th onClick={() => clickSort("serial")}
                  style={{ textAlign: "left", padding: "12px 8px", borderBottom: `1px solid ${C.border}`, fontFamily: MONO, fontSize: 10, letterSpacing: "0.06em", color: sortKey === "serial" && !groupBySet ? C.blue : C.inkSoft, position: "sticky", top: 0, background: C.panel, zIndex: 1, cursor: "pointer", userSelect: "none", whiteSpace: "nowrap" }}>
                  S.NO{sortKey === "serial" && !groupBySet ? (sortDir === 1 ? " ▲" : " ▼") : " ↕"}
                </th>
                {visibleFields.map(f => {
                  const sortable = SORTABLE.includes(f.key);
                  const active = sortKey === f.key && !groupBySet;
                  const resizing = drag && drag.key === f.key;
                  return (
                    <th key={f.key} onClick={() => clickSort(f.key)}
                      style={{ textAlign: "left", padding: "12px 14px", borderBottom: `1px solid ${C.border}`, fontFamily: MONO, fontSize: 10, letterSpacing: "0.06em", textTransform: "uppercase", color: active ? C.blue : C.inkSoft, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", cursor: sortable ? "pointer" : "default", position: "sticky", top: 0, background: C.panel, userSelect: "none", zIndex: 1 }}>
                      {f.label}{sortable && <span style={{ marginLeft: 3, opacity: active ? 1 : 0.35 }}>{active ? (sortDir === 1 ? "▲" : "▼") : "↕"}</span>}
                      {/* Grip sits on the column's trailing edge. Invisible until
                          hovered or dragged so the header stays quiet at rest. */}
                      <span onPointerDown={e => startResize(e, f)} onDoubleClick={e => resetOne(e, f)} onClick={e => e.stopPropagation()}
                        title="Drag to resize · double-click to reset"
                        className="colgrip"
                        style={{ position: "absolute", top: 0, right: 0, width: 9, height: "100%", cursor: "col-resize", touchAction: "none", background: resizing ? C.blue : "transparent", opacity: resizing ? 1 : undefined }} />
                    </th>
                  );
                })}
                <th style={{ borderBottom: `1px solid ${C.border}`, position: "sticky", top: 0, background: C.panel, zIndex: 1 }}></th>
              </tr>
            </thead>
            <tbody>
              {shownEntries.flatMap((entry, i) => {
                const rows = [];
                if (groupBySet && (i === 0 || (shownEntries[i - 1].setNo || "") !== (entry.setNo || ""))) {
                  const inSet = shownEntries.filter(x => (x.setNo || "") === (entry.setNo || ""));
                  const patCount = inSet.reduce((sum, e) => sum + piecesFor(e).length, 0);
                  rows.push(
                    <tr key={"set-" + (entry.setNo || "none") + "-" + i}>
                      <td colSpan={visibleFields.length + 3} style={{ padding: "10px 12px 4px", fontFamily: MONO, fontSize: 11, fontWeight: 700, letterSpacing: "0.08em", color: C.blue, background: "#F4F1E8", borderBottom: `1px solid ${C.border}` }}>
                        {entry.setNo ? "SET " + entry.setNo : "NO SET"} · {inSet.length} pc{inSet.length !== 1 ? "s" : ""} in the outfit{patCount ? ` · ${patCount} pattern${patCount !== 1 ? "s" : ""} linked` : ""}
                      </td>
                    </tr>
                  );
                }
                rows.push(
                  <tr key={entry.id} className="dbrow" style={{ borderBottom: `1px solid ${C.border}`, background: selected.has(entry.id) ? C.blueSoft : i % 2 ? C.zebra : "transparent" }}>
                    <td style={{ padding: "12px 6px 12px 14px", verticalAlign: "top" }}>
                      <input type="checkbox" checked={selected.has(entry.id)}
                        onChange={e => setSelected(prev => { const n = new Set(prev); if (e.target.checked) n.add(entry.id); else n.delete(entry.id); return n; })} />
                    </td>
                    <td style={{ padding: "12px 8px", fontFamily: MONO, fontSize: 12, fontWeight: 600, color: C.blue, verticalAlign: "top" }}>{entry.serial || "—"}</td>
                    {visibleFields.map(f => (
                      <td key={f.key} style={{ padding: "12px 14px", verticalAlign: "top", overflowWrap: "anywhere" }}>{renderCell(entry, f)}</td>
                    ))}
                    <td className="rowacts" style={{ padding: "12px 14px", whiteSpace: "nowrap" }}>
                      <button onClick={async () => {
                        const ord = orders.find(o3 => o3.id === entry.fabricOrderId);
                        const seg = ord?.segments?.find(sg => sg.id === entry.segmentId);
                        let exchange = null;
                        if (entry.weaveDesignId) { try { exchange = await sGet("weave-exchange:" + entry.weaveDesignId); } catch { } }
                        downloadBlob(`techpack-${entry.serial || "x"}.html`, "text/html", buildTechPackHTML(entry, piecesFor(entry), ord, seg, motifsFor(entry), designsFor(entry), exchange));
                        setToast(`Tech pack for #${entry.serial} downloaded — one page, everything production needs.`);
                      }} title="Tech pack — one-page production sheet for this garment" style={{ background: "none", border: "none", color: C.blue, cursor: "pointer", marginRight: 6 }}>📄</button>
                      <label title={weaveDesignFor(entry) ? `Linked: ${weaveDesignFor(entry).designName} — click to replace` : "Import a Weave Studio design (.json export) and link it to this garment"}
                        style={{ color: weaveDesignFor(entry) ? "#2C7A4B" : C.inkSoft, cursor: "pointer", marginRight: 6, display: "inline-block" }}>
                        ⇄
                        <input type="file" accept=".json,application/json" style={{ display: "none" }}
                          onChange={e => { const f = e.target.files?.[0]; if (f) importWeaveExchange(f, entry.id); e.target.value = ""; }} />
                      </label>
                      <button onClick={() => duplicateEntry(entry.id)} title="Duplicate this garment" style={{ background: "none", border: "none", color: C.inkSoft, cursor: "pointer", marginRight: 6 }}>⧉</button>
                      <button onClick={() => deleteEntry(entry.id)} title="Delete row" style={{ background: "none", border: "none", color: C.inkSoft, cursor: "pointer" }}>✕</button>
                    </td>
                  </tr>
                );
                return rows;
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

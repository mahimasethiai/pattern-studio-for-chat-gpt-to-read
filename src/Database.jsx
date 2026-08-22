import { useState, useEffect, useMemo, useRef } from "react";
import { C, FONT, MONO, T, R } from "./theme.js";
import { sGet, sSet } from "./storage.js";
import { Btn, inputStyle } from "./ui.jsx";
import { downloadBlob } from "./exports.js";
import { hexToRgba, SET_PALETTE } from "./theme.js";
import { driveDownload, driveFindFile } from "./drive.js";
import {
  DEFAULT_SCHEMA, newEntry, fieldValue, setFieldValue, STATUS_COLORS, ORDER_STAGES,
  WarpCell, WeftCell, MiniPiece, TextCell, DEFAULT_YARN_COLOR, extractMotifs, extractDesigns, relTime,
} from "./dbShared.jsx";
import { buildSwatchSheetHTML } from "./Reports.jsx";
import { GarmentsTable } from "./GarmentsTable.jsx";
import { patternsForGarment } from "./links.js";
import { parseQuery, matchesQuery, searchableNames } from "./search.js";
import { BoardView, WallView, DetailDrawer } from "./BoardView.jsx";
import { OrdersPanel } from "./OrdersPanel.jsx";
import { StockPanel } from "./StockPanel.jsx";

/* ============================================================
   DATABASE — the single record of your garment sets: which
   patterns belong together, which vendor, and the warp/weft
   fabric story for each. Meant to be the shared source of truth
   Pattern Studio (and eventually Motif Studio) both read from —
   a row here can link to a GRP-xxx garment group in the library.

   Split across five files (file-split task, 2026): this shell
   owns ALL state and every handler; GarmentsTable, BoardView,
   OrdersPanel and Reports are presentational — behaviour is
   unchanged from the pre-split single file.
   ============================================================ */

export function DatabaseView({ index }) {
  const [schema, setSchema] = useState(DEFAULT_SCHEMA);
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [editCell, setEditCell] = useState(null); // {rowId, key}
  const [showFields, setShowFields] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [newFieldName, setNewFieldName] = useState("");
  const [newFieldOpts, setNewFieldOpts] = useState(""); // comma-separated options for a new dropdown field
  const [newFieldType, setNewFieldType] = useState("text");
  const [toast, setToast] = useState("");
  const [q, setQ] = useState("");
  const [groupBySet, setGroupBySet] = useState(false);
  const [sortKey, setSortKey] = useState(null);
  const [sortDir, setSortDir] = useState(1);
  const [selected, setSelected] = useState(() => new Set());
  const [bulkArm, setBulkArm] = useState(false);
  const [stageFilter, setStageFilter] = useState(null);
  const [motifData, setMotifData] = useState(null); // { fetchedAt, motifs }
  const [dbView, setDbView] = useState("dashboard"); // dashboard | garments | board | orders
  const [boardBy, setBoardBy] = useState("garmentTypes"); // board grouping field
  const [fType, setFType] = useState(""); // garments-table filters
  const [fVendor, setFVendor] = useState("");
  const [sinceDate, setSinceDate] = useState(""); // "changed since" diff filter (yyyy-mm-dd)
  const [fHasField, setFHasField] = useState(""); // "has a value" / "missing a value" filter — e.g. Set allotted vs not
  const [fHasMode, setFHasMode] = useState("has");
  const [purchases, setPurchases] = useState([]);
  const [inventory, setInventory] = useState([]);
  const [zoomLvl, setZoomLvl] = useState(1); // whole-view scale: 0.85 / 1 / 1.15
  const [dense, setDense] = useState(false); // compact table density
  const [moving, setMoving] = useState(null); // board: { id, fromCol } while relocating a card
  const [drawerId, setDrawerId] = useState(null); // detail drawer: entry id being viewed/edited
  const [boardMode, setBoardMode] = useState("columns"); // columns | rows — rows scans better with many groups
  const [collapsedRows, setCollapsedRows] = useState(() => new Set());
  const dragRef = useRef(null); // { id, fromCol } — native desktop drag, parallel to tap-to-move
  const [bulkField, setBulkField] = useState("");
  const [bulkVal, setBulkVal] = useState("");
  // Recently-deleted garments, newest last: [{ entry, index, at }]. Kept in a
  // SEPARATE key from db-entries rather than flagging rows with a deletedAt
  // field, because db-entries is read directly by MarkerStudio, Library,
  // CaptureWizard and PatternDetail. A soft-delete flag inside it would show
  // deleted garments in all four until each was taught to filter — exactly the
  // stale-cross-module-assumption bug this codebase has hit before. Keeping
  // db-entries live-only means nothing outside this file needs to change.
  const [trash, setTrash] = useState([]);
  const [undoDel, setUndoDel] = useState(null); // { n } — shows Undo beside the toast right after a delete
  const [showTrash, setShowTrash] = useState(false);
  const [lastEditAt, setLastEditAt] = useState(null);
  const [lastPushAt, setLastPushAt] = useState(null);
  const [dbMarkers, setDbMarkers] = useState([]);
  const [weaveDesigns, setWeaveDesigns] = useState([]); // light summaries: [{designId, designName, importedAt}] — full exchange (swatches etc.) fetched on demand, not kept in state
  const [colourUpdates, setColourUpdates] = useState([]); // [{id, colors}] — motif colours newer than stored weft
  const [orders, setOrders] = useState([]);
  const [showReports, setShowReports] = useState(false);
  const [showVendors, setShowVendors] = useState(false);
  const [vendorMeta, setVendorMeta] = useState({}); // name -> {contact, notes}
  const [reportVendor, setReportVendor] = useState("");
  const [reportSet, setReportSet] = useState("");
  const [newVendor, setNewVendor] = useState("");
  const [showMore, setShowMore] = useState(false);
  const morePanelRef = useRef(null);
  const moreBtnRef = useRef(null);
  useEffect(() => {
    if (!showMore) return;
    const h = (ev) => {
      if (morePanelRef.current && !morePanelRef.current.contains(ev.target)
        && !(moreBtnRef.current && moreBtnRef.current.contains(ev.target))) setShowMore(false);
    };
    document.addEventListener("pointerdown", h);
    return () => document.removeEventListener("pointerdown", h);
  }, [showMore]);
  const fieldsPanelRef = useRef(null);
  const fieldsBtnRef = useRef(null);
  useEffect(() => {
    if (!showFields) return;
    const h = (ev) => {
      if (fieldsPanelRef.current && !fieldsPanelRef.current.contains(ev.target)
        && !(fieldsBtnRef.current && fieldsBtnRef.current.contains(ev.target))) setShowFields(false);
    };
    document.addEventListener("pointerdown", h);
    return () => document.removeEventListener("pointerdown", h);
  }, [showFields]);

  useEffect(() => { (async () => {
    const s = await sGet("db-schema");
    if (s) {
      let fields = (s.fields || DEFAULT_SCHEMA.fields).map(f => {
        if (f.key === "patternNo" && f.label === "Pattern No.") return { ...f, label: "Garment No." };
        if (f.key === "status" && f.label === "Status") return { ...f, label: "Stage" };
        return f;
      });
      // core fields added in later versions get inserted at their default spot
      for (let di = 0; di < DEFAULT_SCHEMA.fields.length; di++) {
        const def = DEFAULT_SCHEMA.fields[di];
        if (!fields.some(f => f.key === def.key)) fields = [...fields.slice(0, di), { ...def }, ...fields.slice(di)];
      }
      // if the user never customised the old default statuses, upgrade them to the pipeline
      const OLD_DEFAULT = ["Idea", "Fabric sourced", "In production", "Complete"];
      const statuses = JSON.stringify(s.statuses || []) === JSON.stringify(OLD_DEFAULT)
        ? DEFAULT_SCHEMA.statuses : (s.statuses || DEFAULT_SCHEMA.statuses);
      setSchema({ ...DEFAULT_SCHEMA, ...s, fields, statuses });
    }
    let ents = (await sGet("db-entries")) || [];
    if (ents.some(e => !e.serial)) { // one-time: assign permanent serial numbers (never renumbered)
      let mx = ents.reduce((m2, e) => Math.max(m2, e.serial || 0), 0);
      ents = ents.map(e => e.serial ? e : { ...e, serial: ++mx });
      sSet("db-entries", ents).catch(() => { });
    }
    setEntries(ents);
    setOrders((await sGet("db-orders")) || []);
    setVendorMeta((await sGet("db-vendor-meta")) || {});
    setMotifData((await sGet("motif-cache")) || null);
    setDbMarkers((await sGet("marker-list")) || []);
    setWeaveDesigns((await sGet("db-weave-designs")) || []);
    setPurchases((await sGet("db-purchases")) || []);
    setInventory((await sGet("db-inventory")) || []);
    setTrash((await sGet("db-trash")) || []);
    setLastEditAt(await sGet("db-lastEditAt").catch(() => null) ?? null);
    setLastPushAt((await sGet("drive-settings"))?.lastPushAt || null);
    setLoading(false);
  })(); }, []);

  // 2.8s is enough to read a confirmation but not enough to notice an Undo,
  // decide, and reach for it — so an undoable toast stays up longer. Losing
  // the toast is not losing the option: the trash persists, and "Recently
  // deleted" restores from it any time.
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => { setToast(""); setUndoDel(null); }, undoDel ? 7000 : 2800);
    return () => clearTimeout(t);
  }, [toast, undoDel]);

  const groupOptions = useMemo(() => {
    const m = new Map();
    for (const p of index) if (p.set) m.set(p.set, (m.get(p.set) || 0) + 1);
    return [...m.entries()]; // [code+name label, piece count]
  }, [index]);

  // Pieces linked to a garment row: preferred by stable dbGarmentId (set at
  // capture time), with the older name-based group link as fallback.
  const piecesFor = (entry) => patternsForGarment(index, entry);

  // Generic "does this garment have a value in field X" check — string/array/
  // number fields (the vast majority: Set, Vendor, notes, any custom field).
  // Object-shaped fields (warp's {type,color}) aren't meaningfully "empty" by
  // this check and are left out of the picker below rather than guessed at.
  const fieldHasValue = (entry, f) => {
    const raw = f.core ? entry[f.key] : (entry.custom || {})[f.key];
    if (Array.isArray(raw)) return raw.length > 0;
    return raw !== undefined && raw !== null && raw !== "";
  };

  // Filtering ONLY — shared by the table (which sorts on top of this) and
  // the Board/Wall views (which group on top of this). Previously Board saw
  // the raw, entirely unfiltered entries list — search/type/vendor/since
  // never reached it at all.
  const filteredEntries = useMemo(() => {
    let base = stageFilter == null ? entries : entries.filter(e => (e.status || "") === stageFilter);
    if (fType) base = base.filter(e => (e.garmentTypes || []).includes(fType));
    if (fVendor) base = base.filter(e => (e.vendor || "") === fVendor);
    if (sinceDate) {
      const t0 = new Date(sinceDate + "T00:00:00").getTime();
      base = base.filter(e => (e.statusHistory || []).some(h => h.at >= t0) || (e.createdAt && new Date(e.createdAt).getTime() >= t0));
    }
    if (fHasField) {
      const f = schema.fields.find(x => x.key === fHasField);
      if (f) base = base.filter(e => fieldHasValue(e, f) === (fHasMode === "has"));
    }
    const parsed = parseQuery(q, schema.fields);
    if (!parsed.text.length && !parsed.terms.length) return base;
    return base.filter(e => matchesQuery(e, parsed,
      [e.name, e.vendor, e.notes, e.patternNo, e.setNo, e.status, (e.garmentTypes || []).join(" ")]
        .join(" ").toLowerCase()));
  }, [entries, q, stageFilter, fType, fVendor, sinceDate, fHasField, fHasMode, schema.fields]);

  const shownEntries = useMemo(() => {
    let list = filteredEntries;
    if (groupBySet) {
      list = [...list].sort((a, b) => {
        const av = a.setNo === "" ? Infinity : parseFloat(a.setNo) || Infinity;
        const bv = b.setNo === "" ? Infinity : parseFloat(b.setNo) || Infinity;
        return av - bv || (a.name || "").localeCompare(b.name || "");
      });
    } else if (sortKey) {
      const numeric = sortKey === "patternNo" || sortKey === "setNo" || sortKey === "serial";
      list = [...list].sort((a, b) => {
        const val = (x) => sortKey === "garmentTypes" ? (x.garmentTypes || []).join(",")
          : sortKey === "dates" ? (x.followUpDate || x.orderDate || "9999") // ISO dates compare lexically
          : (x[sortKey] ?? "");
        const av = val(a), bv = val(b);
        if (numeric) {
          const an = av === "" ? Infinity : parseFloat(av) || Infinity;
          const bn = bv === "" ? Infinity : parseFloat(bv) || Infinity;
          return (an - bn) * sortDir;
        }
        return String(av).localeCompare(String(bv)) * sortDir;
      });
    }
    return list;
  }, [filteredEntries, groupBySet, sortKey, sortDir]);

  const SORTABLE = ["serial", "name", "garmentTypes", "patternNo", "setNo", "vendor", "status", "dates"];
  const clickSort = (key) => {
    if (!SORTABLE.includes(key)) return;
    if (sortKey === key) setSortDir(d => -d);
    else { setSortKey(key); setSortDir(1); }
  };

  const saveSchema = async (s) => { setSchema(s); await sSet("db-schema", s).catch(() => { }); };
  const saveVendorMeta = async (m) => { setVendorMeta(m); await sSet("db-vendor-meta", m).catch(() => { }); };

  const syncMotifs = async () => {
    try {
      const dcfg = await sGet("drive-settings");
      if (!dcfg?.clientId) { setToast("Add your Google Client ID in Library → Settings first."); return; }
      setToast("Looking for Motif Studio's snapshot in TextileStudioData…");
      const f = await driveFindFile(dcfg.clientId, "motif-studio-snapshot.json");
      if (!f) { setToast("No motif-studio-snapshot.json in Drive yet — push from Motif Studio first."); return; }
      const text = await driveDownload(dcfg.clientId, f.id);
      const parsed = JSON.parse(text);
      const motifs = extractMotifs(parsed);
      const designs = extractDesigns(parsed);
      const cache = { fetchedAt: new Date().toISOString(), motifs, designs };
      await sSet("motif-cache", cache);
      setMotifData(cache);
      // colour authority: colours chosen on the design table for THIS garment
      // outrank motif-level preset colours (which remain the fallback)
      const colsFor = (garmentId) => {
        const dz = designs.filter(d => d.garmentId === garmentId);
        if (dz.length) {
          const set = new Set();
          for (const d of dz) { if (d.baseColor) set.add(d.baseColor); for (const c of d.colors || []) set.add(c); }
          if (set.size) return [...set];
        }
        return [...new Set(motifs.filter(m => (m.garmentIds || []).includes(garmentId)).flatMap(m => m.colors || []))];
      };
      // auto-fill weft colours from motif palettes — only on garments whose
      // weft is still empty, never overwriting colours you chose yourself
      let filled = 0;
      const nextEntries = entries.map(en => {
        if ((en.weft || []).length) return en;
        const cols = colsFor(en.id);
        if (!cols.length) return en;
        filled++;
        return { ...en, weft: cols.slice(0, 6).map(c => ({ type: "", color: c })) };
      });
      if (filled) await saveEntries(nextEntries);
      // garments whose weft EXISTS but no longer matches their motifs' colours:
      // never overwrite silently — surface a count and let the user apply.
      const updates = [];
      for (const en of nextEntries) {
        if (!(en.weft || []).length) continue;
        const cols = colsFor(en.id);
        if (!cols.length) continue;
        const cur = new Set((en.weft || []).map(w => (w.color || "").toLowerCase()));
        const differs = cols.length !== cur.size || cols.some(c => !cur.has(c.toLowerCase()));
        if (differs) updates.push({ id: en.id, colors: cols });
      }
      setColourUpdates(updates);
      setToast(`Synced ${motifs.length} motif${motifs.length !== 1 ? "s" : ""}${designs.length ? ` · ${designs.length} saved design${designs.length !== 1 ? "s" : ""} (design colours take priority)` : ""}${filled ? ` · weft colours auto-filled on ${filled} garment${filled !== 1 ? "s" : ""}` : ""}${updates.length ? ` · ${updates.length} garment${updates.length !== 1 ? "s" : ""} have newer colours (see banner)` : ""}.`);
    } catch (e) { setToast("Motif sync: " + (e.message || "failed")); }
  };
  const motifsFor = (entry) => (motifData?.motifs || []).filter(m => (m.garmentIds || []).includes(entry.id));
  const designsFor = (entry) => (motifData?.designs || []).filter(d => d.garmentId === entry.id);
  const setNos = useMemo(() => [...new Set(entries.map(e => e.setNo).filter(Boolean))].sort((a, b) => (parseFloat(a) || 0) - (parseFloat(b) || 0)), [entries]);
  // Undo stack for entry mutations. Every change to the garment list — cell
  // edits, bulk edits, imports, deletes, restores — routes through
  // saveEntries, so snapshotting there covers all of them at once without
  // each call site needing to know about undo. Bounded so a long session
  // can't grow it without limit; entries are plain JSON, so a shallow copy
  // of the array is enough (updateEntry replaces objects rather than
  // mutating them).
  const UNDO_MAX = 30;
  const undoStack = useRef([]);
  const [undoDepth, setUndoDepth] = useState(0); // mirrors the ref so the button can re-render

  const saveEntries = async (list, { snapshot = true } = {}) => {
    if (snapshot) {
      undoStack.current = [...undoStack.current, entries].slice(-UNDO_MAX);
      setUndoDepth(undoStack.current.length);
    }
    setEntries(list); setLastEditAt(Date.now());
    sSet("db-lastEditAt", Date.now()).catch(() => { });
    await sSet("db-entries", list).catch(() => { });
  };

  const undoLastEdit = async () => {
    if (!undoStack.current.length) return;
    const prev = undoStack.current[undoStack.current.length - 1];
    undoStack.current = undoStack.current.slice(0, -1);
    setUndoDepth(undoStack.current.length);
    // snapshot:false — undoing is not itself an undoable step, otherwise the
    // button would just toggle between two states forever.
    await saveEntries(prev, { snapshot: false });
    setToast("Reverted the last change.");
  };
  const saveOrders = async (list) => { setOrders(list); setLastEditAt(Date.now()); sSet("db-lastEditAt", Date.now()).catch(() => { }); await sSet("db-orders", list).catch(() => { }); };
  const savePurchases = async (list) => { setPurchases(list); setLastEditAt(Date.now()); sSet("db-lastEditAt", Date.now()).catch(() => { }); await sSet("db-purchases", list).catch(() => { }); };
  const saveInventory = async (list) => { setInventory(list); setLastEditAt(Date.now()); sSet("db-lastEditAt", Date.now()).catch(() => { }); await sSet("db-inventory", list).catch(() => { }); };

  const updateEntry = (id, patch) => saveEntries(entries.map(e => {
    if (e.id !== id) return e;
    if (patch.status !== undefined && patch.status !== e.status) {
      const hist = [...(e.statusHistory || []), { status: patch.status, at: Date.now() }].slice(-30);
      return { ...e, ...patch, statusHistory: hist };
    }
    return { ...e, ...patch };
  }));
  // Cap on how many deletions are recoverable. Deep enough that a bad
  // afternoon is undoable, shallow enough that the trash can't grow without
  // bound in a store that never gets garbage collected.
  const TRASH_MAX = 50;
  const saveTrash = async (list) => { setTrash(list); await sSet("db-trash", list).catch(() => { }); };

  // Deletion is recoverable rather than confirmed. A confirm dialog on every
  // row gets clicked through within a day and then protects nothing; keeping
  // the row retrievable protects the mis-tap that a dialog would have waved
  // past. Note the ✕ sits next to Duplicate in the table, so a slip does
  // roughly the opposite of what was intended — worth being recoverable.
  const deleteEntries = async (ids) => {
    const idSet = new Set(ids);
    const removed = entries.map((e, i) => ({ entry: e, index: i })).filter(x => idSet.has(x.entry.id));
    if (!removed.length) return;
    await saveEntries(entries.filter(e => !idSet.has(e.id)));
    await saveTrash([...trash, ...removed.map(r => ({ ...r, at: Date.now() }))].slice(-TRASH_MAX));
    const what = removed.length === 1
      ? `"${removed[0].entry.name || "#" + removed[0].entry.serial}"`
      : `${removed.length} garments`;
    setUndoDel({ n: removed.length });
    setToast(`Deleted ${what}.`);
  };
  const deleteEntry = (id) => deleteEntries([id]);

  // Restores at the original row position rather than appending, so an undo
  // leaves the table looking the way it did before — ascending order so that
  // earlier indices are in place before later ones are computed against them.
  const restoreFromTrash = async (keys) => {
    const wanted = new Set(keys);
    const picked = trash.filter(t => wanted.has(t.entry.id));
    if (!picked.length) return;
    const live = new Set(entries.map(e => e.id));
    const list = [...entries];
    for (const t of [...picked].sort((a, b) => a.index - b.index)) {
      if (live.has(t.entry.id)) continue; // already back (e.g. re-created by hand) — don't duplicate it
      list.splice(Math.min(t.index, list.length), 0, t.entry);
    }
    await saveEntries(list);
    await saveTrash(trash.filter(t => !wanted.has(t.entry.id)));
    setUndoDel(null);
    setToast(`Restored ${picked.length} garment${picked.length !== 1 ? "s" : ""}.`);
  };
  const undoDelete = () => restoreFromTrash(trash.slice(-(undoDel?.n || 1)).map(t => t.entry.id));
  const nextSerial = () => entries.reduce((m2, e) => Math.max(m2, e.serial || 0), 0) + 1;
  const addRow = () => saveEntries([...entries, { ...newEntry(), serial: nextSerial() }]);
  const duplicateEntry = (id) => {
    const src2 = entries.find(e => e.id === id);
    if (!src2) return;
    const copy = { ...src2, id: "d" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), serial: nextSerial(), name: (src2.name || "unnamed") + " copy", fabricOrderId: "", segmentId: "", markerId: undefined, markerLenCm: undefined, markerEfficiency: undefined, custom: { ...(src2.custom || {}) }, warp: { ...(src2.warp || {}) }, weft: (src2.weft || []).map(w => ({ ...w })) };
    const i2 = entries.findIndex(e => e.id === id);
    saveEntries([...entries.slice(0, i2 + 1), copy, ...entries.slice(i2 + 1)]);
    setToast(`#${copy.serial} created as a copy of #${src2.serial} — order link and marker cleared, edit what differs.`);
  };
  // Ctrl/Cmd+Z anywhere in the Database view. Ignored while a field has
  // focus so it doesn't fight the browser's own text undo inside an input.
  useEffect(() => {
    const h = (e) => {
      if (!(e.key === "z" || e.key === "Z") || !(e.metaKey || e.ctrlKey) || e.shiftKey) return;
      const t = e.target;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      e.preventDefault();
      undoLastEdit();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  });

  const saveCurrentView = () => {
    const name = window.prompt("Name this view (filters, sort, grouping and card fields are saved):");
    if (!name || !name.trim()) return;
    // fHasField/fHasMode/sinceDate were missing here: a view saved with a
    // "Set is empty" or "changed since" filter active came back without it,
    // silently showing more rows than the view was defined to show.
    const v = {
      id: "v" + Date.now().toString(36), name: name.trim(), dbView, q, fType, fVendor, stageFilter,
      groupBySet, dense, sortKey, sortDir, boardBy, boardMode,
      fHasField, fHasMode, sinceDate,
      boardFields: schema.boardFields || [],
    };
    saveSchema({ ...schema, savedViews: [...(schema.savedViews || []), v] });
    setToast(`View "${v.name}" saved.`);
  };
  const applyView = (v) => {
    setDbView(v.dbView || "garments"); setQ(v.q || ""); setFType(v.fType || ""); setFVendor(v.fVendor || "");
    setStageFilter(v.stageFilter ?? null); setGroupBySet(!!v.groupBySet); setDense(!!v.dense);
    setSortKey(v.sortKey ?? null); setSortDir(v.sortDir || 1); setBoardBy(v.boardBy || "garmentTypes");
    setBoardMode(v.boardMode || "columns");
    // Default to cleared rather than left-as-is, so applying a view always
    // produces the same result regardless of what was on screen before it.
    setFHasField(v.fHasField || ""); setFHasMode(v.fHasMode || "has"); setSinceDate(v.sinceDate || "");
    if (v.boardFields) saveSchema({ ...schema, boardFields: v.boardFields });
  };

  const importRows = async (rows) => {
    let mx = entries.reduce((m2, e) => Math.max(m2, e.serial || 0), 0);
    const mapped = rows.map(r => ({ ...newEntry(), serial: ++mx, name: r.name, garmentTypes: r.garmentTypes, patternNo: r.patternNo, setNo: r.setNo }));
    await saveEntries([...entries, ...mapped]);
    setShowImport(false);
    setToast(`Imported ${mapped.length} rows — review Vendor/Warp/Weft/Status per row; nothing there was guessed.`);
  };

  // Add a new option to a choice field's list from wherever the user is — the
  // table cell, the drawer, or the board — instead of only via Manage fields.
  // The other half of the weave↔pattern loop — Weave Studio already exports
  // a `weave-to-pattern-exchange` v1 file (real rendered cloth swatch,
  // finished physical dimensions, the yarn palette, motifs used); this reads
  // it in. Full exchange (swatches, motif thumbs — can be sizeable) is
  // stored under its own key, NOT kept in component state; only the light
  // summary list lives in state, matching the motif-cache pattern already
  // used for Motif Studio.
  const importWeaveExchange = async (file, garmentId) => {
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      if (data.kind !== "weave-to-pattern-exchange") throw new Error('Not a Weave Studio export (expected "weave-to-pattern-exchange", got "' + (data.kind || "unknown") + '").');
      const designId = data.source?.designId || ("wd" + Date.now().toString(36));
      await sSet("weave-exchange:" + designId, data);
      const summary = { designId, designName: data.source?.designName || data.fabric?.name || "Untitled design", importedAt: Date.now() };
      const nextList = [summary, ...weaveDesigns.filter(w => w.designId !== designId)];
      await sSet("db-weave-designs", nextList);
      setWeaveDesigns(nextList);
      if (garmentId) await updateEntry(garmentId, { weaveDesignId: designId });
      setToast(`Imported "${summary.designName}" from Weave Studio${garmentId ? " and linked it to this garment" : ""} — ${data.yarns?.length || 0} yarns, ${data.motifs?.length || 0} motifs.`);
      return designId;
    } catch (e) {
      setToast("Weave Studio import: " + (e.message || "couldn't read that file"));
      return null;
    }
  };
  const weaveDesignFor = (entry) => entry?.weaveDesignId ? weaveDesigns.find(w => w.designId === entry.weaveDesignId) : null;

  const addFieldOption = (field, value) => {
    if (!value || !value.trim()) return;
    const v = value.trim();
    if (field.optionsKey) {
      if ((schema[field.optionsKey] || []).includes(v)) return;
      saveSchema({ ...schema, [field.optionsKey]: [...(schema[field.optionsKey] || []), v] });
    } else {
      if ((field.options || []).includes(v)) return;
      saveSchema({ ...schema, fields: schema.fields.map(x => x.key === field.key ? { ...x, options: [...(x.options || []), v] } : x) });
    }
  };

  const addField = async () => {
    const name = newFieldName.trim();
    if (!name) return;
    const key = "c_" + name.toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 30) + Date.now().toString(36).slice(-3);
    const field = { key, label: name, type: newFieldType, core: false, visible: true };
    if (newFieldType === "select") field.options = newFieldOpts.split(",").map(s => s.trim()).filter(Boolean);
    await saveSchema({ ...schema, fields: [...schema.fields, field] });
    setNewFieldName(""); setNewFieldOpts("");
  };
  const toggleFieldVisible = (key) => saveSchema({ ...schema, fields: schema.fields.map(f => f.key === key ? { ...f, visible: !f.visible } : f) });
  const removeCustomField = (key) => saveSchema({ ...schema, fields: schema.fields.filter(f => f.key !== key) });
  const moveField = (key, dir) => {
    const idx = schema.fields.findIndex(f => f.key === key);
    const j = idx + dir;
    if (j < 0 || j >= schema.fields.length) return;
    const next = [...schema.fields];
    [next[idx], next[j]] = [next[j], next[idx]];
    saveSchema({ ...schema, fields: next });
  };

  const visibleFields = schema.fields.filter(f => f.visible);

  const renderCell = (entry, f) => {
    const editing = editCell && editCell.rowId === entry.id && editCell.key === f.key;
    const v = fieldValue(entry, f);
    const set = (nv) => updateEntry(entry.id, setFieldValue(entry, f, nv));

    if (f.type === "warp") return <WarpCell value={v} editing={editing} onChange={set} onStartEdit={() => setEditCell({ rowId: entry.id, key: f.key })} />;
    if (f.type === "weft") return <WeftCell value={v} warp={entry.warp} editing={editing} onChange={set} onStartEdit={() => setEditCell({ rowId: entry.id, key: f.key })} />;

    if (f.type === "dates") {
      if (!editing) {
        const od = entry.orderDate, fu = entry.followUpDate;
        const today = new Date().toISOString().slice(0, 10);
        const lastStage = schema.statuses[schema.statuses.length - 1];
        const late = fu && fu <= today && entry.status !== lastStage;
        return (
          <button onClick={() => setEditCell({ rowId: entry.id, key: f.key })} style={{ background: "none", border: "none", cursor: "pointer", padding: 0, textAlign: "left" }}>
            <div style={{ fontFamily: MONO, fontSize: 12, color: C.inkSoft }}>{od ? "ord " + od : "ord —"}</div>
            <div style={{ fontFamily: MONO, fontSize: 12, fontWeight: late ? 700 : 400, color: late ? C.mark : C.inkSoft }}>{late ? "⚠ " : ""}{fu ? "f-up " + fu : "f-up —"}</div>
          </button>
        );
      }
      return (
        <div className="grid gap-1">
          <label style={{ fontFamily: MONO, fontSize: 10, color: C.inkSoft }}>ordered
            <input type="date" value={entry.orderDate || ""} onChange={e => updateEntry(entry.id, { orderDate: e.target.value })}
              style={{ ...inputStyle, padding: "5px 8px", fontSize: 13, display: "block", marginTop: 2 }} />
          </label>
          <label style={{ fontFamily: MONO, fontSize: 10, color: C.inkSoft }}>follow-up
            <input type="date" value={entry.followUpDate || ""} onChange={e => updateEntry(entry.id, { followUpDate: e.target.value })}
              style={{ ...inputStyle, padding: "5px 8px", fontSize: 13, display: "block", marginTop: 2 }} />
          </label>
        </div>
      );
    }
    if (f.type === "date") {
      return <input type="date" value={v || ""} onChange={e => set(e.target.value)} style={{ ...inputStyle, padding: "5px 8px", fontSize: 13, width: 150 }} />;
    }
    if (f.type === "order") {
      const ord = orders.find(o => o.id === entry.fabricOrderId);
      const seg = ord?.segments?.find(sg => sg.id === entry.segmentId);
      if (!editing) {
        return (
          <button onClick={() => setEditCell({ rowId: entry.id, key: f.key })} style={{ background: "none", border: "none", cursor: "pointer", padding: 0, textAlign: "left" }}>
            {ord ? (
              <>
                <div style={{ fontFamily: MONO, fontSize: 12, color: C.blue, fontWeight: 700 }}>ORD-{ord.serial}{seg ? " · " + seg.name : ""}</div>
                {seg && <div style={{ fontFamily: MONO, fontSize: 10, color: C.inkSoft }}>{seg.fromM}–{seg.toM} m</div>}
              </>
            ) : <span style={{ fontFamily: FONT, fontSize: 13, color: C.inkSoft }}>—</span>}
          </button>
        );
      }
      return (
        <div className="grid gap-1" style={{ minWidth: 150 }}>
          <select value={entry.fabricOrderId || ""} style={{ ...inputStyle, padding: "5px 8px", fontSize: 12 }}
            onChange={e => {
              const oid = e.target.value;
              const o = orders.find(x => x.id === oid);
              // the warp lives on the loom: linking copies vendor + warp from the order
              updateEntry(entry.id, {
                fabricOrderId: oid, segmentId: "",
                ...(o ? { vendor: o.vendor || entry.vendor, warp: o.warp ? { ...o.warp } : entry.warp } : {}),
              });
            }}>
            <option value="">— none —</option>
            {orders.map(o => <option key={o.id} value={o.id}>ORD-{o.serial} · {o.name || o.vendor || "order"}</option>)}
          </select>
          {ord && (
            <select value={entry.segmentId || ""} style={{ ...inputStyle, padding: "5px 8px", fontSize: 12 }}
              onChange={e => {
                const sid = e.target.value;
                const sg2 = (ord.segments || []).find(x => x.id === sid);
                updateEntry(entry.id, { segmentId: sid, ...(sg2 && sg2.weft?.length ? { weft: sg2.weft.map(w => ({ ...w })) } : {}) });
              }}>
              <option value="">segment…</option>
              {(ord.segments || []).map(sg2 => <option key={sg2.id} value={sg2.id}>{sg2.name} · {sg2.fromM}–{sg2.toM} m</option>)}
            </select>
          )}
        </div>
      );
    }
    if (f.type === "group") {
      return (
        <select value={v || ""} onChange={e => set(e.target.value)} style={{ ...inputStyle, padding: "6px 8px", fontSize: 13, minWidth: 130 }}>
          <option value="">— none —</option>
          {groupOptions.map(([label, count]) => <option key={label} value={label}>{label} ({count})</option>)}
        </select>
      );
    }
    if (f.type === "select") {
      const opts = f.optionsKey ? (schema[f.optionsKey] || []) : (f.options || []);
      const statusIdx = f.optionsKey === "statuses" ? opts.indexOf(v) : -1;
      return (
        <span className="flex items-center gap-1">
        {statusIdx >= 0 && <span style={{ width: 8, height: 8, borderRadius: "50%", background: STATUS_COLORS[statusIdx % STATUS_COLORS.length], display: "inline-block", flexShrink: 0 }} />}
        <select value={v || ""} onChange={e => {
          if (e.target.value === "__new__") {
            const v2 = window.prompt(`New ${f.label.toLowerCase()}:`);
            if (v2 && v2.trim()) { addFieldOption(f, v2.trim()); set(v2.trim()); }
            return;
          }
          set(e.target.value);
        }} style={{ ...inputStyle, padding: "6px 8px", fontSize: 13, minWidth: 110 }}>
          <option value="">—</option>
          {opts.map(o => <option key={o} value={o}>{o}</option>)}
          {v && !opts.includes(v) && <option value={v}>{v}</option>}
          <option value="__new__">+ New…</option>
        </select>
        </span>
      );
    }
    if (f.type === "multiselect") {
      const opts = schema[f.optionsKey] || [];
      if (f.multi !== true) {
        // Single-value mode (the default): a clean dropdown like every other
        // choice field. Storage stays a one-item list, so flipping "allow
        // multiple" back on in Manage fields loses nothing.
        const cur = (v || [])[0] || "";
        return (
          <select value={cur} onChange={e => {
            if (e.target.value === "__new__") {
              const v2 = window.prompt(`New ${f.label.toLowerCase()}:`);
              if (v2 && v2.trim()) { addFieldOption(f, v2.trim()); set([v2.trim()]); }
              return;
            }
            set(e.target.value ? [e.target.value] : []);
          }} style={{ ...inputStyle, padding: "6px 8px", fontSize: 13, minWidth: 110 }}>
            <option value="">—</option>
            {opts.map(o => <option key={o} value={o}>{o}</option>)}
            {cur && !opts.includes(cur) && <option value={cur}>{cur}</option>}
            <option value="__new__">+ New…</option>
          </select>
        );
      }
      const arr = Array.isArray(v) ? v : [];
      if (!editing) {
        return (
          <button onClick={() => setEditCell({ rowId: entry.id, key: f.key })} style={{ background: "none", border: "none", cursor: "pointer", padding: 0, textAlign: "left" }}>
            {arr.length ? (
              <span className="flex gap-1 flex-wrap">
                {arr.map(t => {
                  const ti = Math.max(0, (schema.garmentTypes || []).indexOf(t));
                  const col = SET_PALETTE[ti % SET_PALETTE.length];
                  return <span key={t} style={{ fontFamily: FONT, fontSize: 10, fontWeight: 600, padding: "2px 8px", borderRadius: 999, background: hexToRgba(col, 0.14), color: col, border: `1px solid ${hexToRgba(col, 0.35)}` }}>{t}</span>;
                })}
              </span>
            ) : <span style={{ fontFamily: FONT, fontSize: 12, color: C.inkSoft }}>—</span>}
          </button>
        );
      }
      return (
        <div className="flex flex-wrap gap-1" style={{ minWidth: 140 }}>
          {opts.map(o => (
            <label key={o} className="flex items-center gap-1" style={{ fontFamily: FONT, fontSize: 11 }}>
              <input type="checkbox" checked={arr.includes(o)} onChange={e => set(e.target.checked ? [...arr, o] : arr.filter(x => x !== o))} />
              {o}
            </label>
          ))}
        </div>
      );
    }
    // text
    if (!editing) {
      const linked = f.key === "name" ? piecesFor(entry) : [];
      return (
        <div>
          <button onClick={() => setEditCell({ rowId: entry.id, key: f.key })} style={{ background: "none", border: "none", cursor: "text", padding: "2px 0", textAlign: "left", fontFamily: FONT, fontSize: f.key === "name" ? 14.5 : 13, color: C.ink, minHeight: 18, width: "100%", fontWeight: f.key === "name" ? 600 : 400 }}>
            {v || <span style={{ color: C.inkSoft }}>—</span>}
          </button>
          {linked.length > 0 && (
            <div className="flex items-center gap-0.5 flex-wrap" title={linked.map(p => p.code + " " + (p.name || "")).join(", ")}>
              {linked.slice(0, 5).map(p => <MiniPiece key={p.id} pts={p.outlineCm} title={p.code + " " + (p.name || "")} />)}
              <span style={{ fontFamily: MONO, fontSize: 10, color: C.blue }}>{linked.length} pattern{linked.length !== 1 ? "s" : ""}</span>
            </div>
          )}
          {f.key === "name" && (motifsFor(entry).length > 0 || designsFor(entry).length > 0) && (
            <div style={{ fontFamily: MONO, fontSize: 10, color: "#B15FBD", marginTop: 2 }} title={[...designsFor(entry).map(d => "design: " + (d.name || d.id)), ...motifsFor(entry).map(m => m.name)].join(", ")}>
              ✦ {motifsFor(entry).length} motif{motifsFor(entry).length !== 1 ? "s" : ""}{designsFor(entry).length ? ` · ${designsFor(entry).length} design${designsFor(entry).length !== 1 ? "s" : ""}` : ""}
            </div>
          )}
        </div>
      );
    }
    return (
      <TextCell value={v || ""} onCommit={nv => set(nv)} onDone={() => setEditCell(null)}
        style={{ ...inputStyle, padding: "6px 8px", fontSize: 13, minWidth: 110 }} />
    );
  };

  if (loading) return <div style={{ fontFamily: FONT, color: C.inkSoft, padding: 60, textAlign: "center" }}>Loading database…</div>;

  return (
    <div className="grid gap-4 dbroot" style={{ minWidth: 0 }}>
      <style>{`
        .dbrow:hover { background: var(--row-hover) !important; }
        /* Four icons on every row is a lot of standing noise on a dense
           table. They stay reachable — keyboard focus reveals them too, so
           hiding them doesn't make them unusable without a mouse. */
        .rowacts { opacity: 0; transition: opacity 110ms ease; }
        .dbrow:hover .rowacts, .rowacts:focus-within { opacity: 1; }
        @media (hover: none) { .rowacts { opacity: 1; } }
        .dbdense td, .dbdense th { padding: 5px 8px !important; font-size: ${T.meta}px !important; }
        .dbdense svg { transform: scale(0.8); transform-origin: left center; }
        /* The app had no focus styling at all, so tabbing through it was
           invisible. :focus-visible only shows for keyboard use, so this
           costs mouse users nothing. */
        .dbroot :focus-visible { outline: 2px solid ${C.blue}; outline-offset: 2px; border-radius: ${R.sm}px; }
        /* Resize grips stay invisible until the header is hovered, so twelve
           of them don't add twelve vertical rules to a resting table. */
        .colgrip { opacity: 0; transition: opacity 120ms ease, background 120ms ease; }
        th:hover > .colgrip { opacity: 1; background: ${C.border}; }
        .colgrip:hover { background: ${C.blue} !important; opacity: 1 !important; }
        @media (prefers-reduced-motion: reduce) { .dbroot * { transition: none !important; animation: none !important; } }
      `}</style>
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-baseline gap-2 flex-wrap">
          <h2 style={{ fontFamily: FONT, fontWeight: T.bold, fontSize: T.head, color: C.ink, margin: 0, letterSpacing: "-0.01em" }}>Database</h2>
          <span style={{ fontFamily: MONO, fontSize: T.meta, color: C.inkFaint }}>{entries.length} garments · {setNos.length} sets{orders.length ? ` · ${orders.length} orders` : ""}</span>
        </div>
        <div className="flex gap-2 flex-wrap items-center">
          {undoDepth > 0 && (
            <Btn kind="ghost" small onClick={undoLastEdit} title="Undo the last change (Ctrl/Cmd+Z)">↩ Undo</Btn>
          )}
          <Btn kind="gold" small onClick={syncMotifs}>✦ Sync motifs</Btn>
          {dbView === "orders"
            ? <Btn kind="blue" small onClick={() => {
                const mx = orders.reduce((m2, o) => Math.max(m2, o.serial || 0), 0);
                saveOrders([{ id: "o" + Date.now().toString(36), serial: mx + 1, name: "", vendor: "", widthCm: "120", totalM: "30", warp: { type: "", color: "#D8CBB0" }, orderDate: "", followUpDate: "", status: "Designed", notes: "", segments: [] }, ...orders]);
              }}>+ New order</Btn>
            : <Btn kind="blue" small onClick={addRow}>+ Add garment</Btn>}
          <span ref={moreBtnRef}><Btn kind="ghost" small onClick={() => setShowMore(v => !v)}>⋯ More</Btn></span>
        </div>
      </div>
      {showMore && (
        <div ref={morePanelRef} className="flex gap-2 flex-wrap" style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 12, padding: 10 }}>
          <span ref={fieldsBtnRef}><Btn kind="ghost" small onClick={() => { setDbView("garments"); setShowFields(v => !v); setShowMore(false); }}>⚙ Manage fields</Btn></span>
          <Btn kind="ghost" small onClick={() => { setDbView("garments"); setShowVendors(v => !v); setShowMore(false); }}>👥 Vendors</Btn>
          <Btn kind="ghost" small onClick={() => { setDbView("garments"); setShowReports(v => !v); setShowMore(false); }}>📄 Reports</Btn>
          <Btn kind="ghost" small onClick={() => { setDbView("garments"); setShowImport(v => !v); setShowMore(false); }}>⬆ Smart paste import</Btn>
          <Btn kind="ghost" small disabled={!entries.length} onClick={() => { downloadBlob("colour-sheet.html", "text/html", buildSwatchSheetHTML(entries, schema)); setToast("Colour sheet downloaded — one page, every set's warp/weft at a glance."); setShowMore(false); }}>🎨 Colour sheet</Btn>
          <Btn kind="ghost" small onClick={() => { saveCurrentView(); setShowMore(false); }}>💾 Save current view</Btn>
        </div>
      )}
      <div className="flex items-center gap-3 flex-wrap">
        <div className="flex gap-1" style={{ background: C.sunken, border: `1px solid ${C.border}`, borderRadius: 10, padding: 3 }}>
          {[["dashboard", "Dashboard"], ["garments", "Garments"], ["board", "Board"], ["wall", "Wall"], ["orders", "Fabric orders"], ["purchases", "Purchases"], ["inventory", "Inventory"]].map(([v2, label]) => {
            // Counts belong on tabs whose data differs from each other.
            // Garments, Board and Wall are three presentations of the SAME
            // filtered set, so they were printing an identical number three
            // times — noise, not information. It stays on Garments as the
            // primary view; Board and Wall inherit it.
            const count = v2 === "orders" ? orders.length
              : v2 === "purchases" ? purchases.length
              : v2 === "inventory" ? inventory.length
              : v2 === "garments" ? filteredEntries.length
              : null;
            const active = dbView === v2;
            return (
              <button key={v2} onClick={() => setDbView(v2)}
                style={{ fontFamily: FONT, fontWeight: T.med, fontSize: T.body, padding: "6px 13px", borderRadius: 7, cursor: "pointer", border: "none", background: active ? C.ink : "transparent", color: active ? C.onInk : C.inkSoft }}>
                {label}
                {count != null && count > 0 && (
                  <span style={{ fontFamily: MONO, fontSize: T.micro, marginLeft: 6, opacity: active ? 0.75 : 0.6 }}>{count}</span>
                )}
              </button>
            );
          })}
        </div>
        {(schema.savedViews || []).map(v3 => (
          <span key={v3.id} className="flex items-center" style={{ border: `1px solid ${C.border}`, borderRadius: 999, background: C.panel2 }}>
            <button onClick={() => applyView(v3)} title="Apply this saved view" style={{ fontFamily: FONT, fontSize: 12, fontWeight: 600, color: C.ink, background: "none", border: "none", cursor: "pointer", padding: "4px 4px 4px 12px" }}>{v3.name}</button>
            <button onClick={() => { if (window.confirm(`Delete view "${v3.name}"?`)) saveSchema({ ...schema, savedViews: (schema.savedViews || []).filter(x => x.id !== v3.id) }); }}
              style={{ background: "none", border: "none", color: C.inkSoft, cursor: "pointer", padding: "4px 10px 4px 2px", fontSize: 11 }}>✕</button>
          </span>
        ))}
        <span className="flex items-center gap-1" style={{ marginLeft: "auto" }}>
          {[0.85, 1, 1.15].map(z => (
            <button key={z} onClick={() => setZoomLvl(z)} title="Scale the whole view — smaller fits more, larger reads easier"
              style={{ fontFamily: MONO, fontSize: 10, padding: "3px 8px", borderRadius: 999, cursor: "pointer", border: `1px solid ${zoomLvl === z ? C.ink : C.border}`, background: zoomLvl === z ? C.ink : "transparent", color: zoomLvl === z ? C.onInk : C.inkSoft }}>
              {Math.round(z * 100)}%
            </button>
          ))}
        </span>
      </div>
      {(dbView === "garments" || dbView === "board" || dbView === "wall") && (
        <div className="flex items-center gap-2 flex-wrap" style={{ background: C.sunken, border: `1px solid ${C.border}`, borderRadius: 10, padding: "8px 10px" }}>
          <span style={{ position: "relative", display: "inline-flex", alignItems: "center" }}>
            <input value={q} onChange={e => setQ(e.target.value)}
              placeholder="Search, or vendor:shanti stage:ordered"
              title={`Type words to search everything, or narrow by field:\n  vendor:shanti      that vendor\n  stage:ordered      that stage\n  set:3              that set\n  vendor:"raj mills" quoted for values with spaces\n  -vendor:shanti     everything except\n  vendor:            rows where vendor is empty\nCombine freely: blue set:3 -stage:ready\nSearchable: ${searchableNames(schema.fields).join(", ")}`}
              style={{ ...inputStyle, maxWidth: 300, padding: "6px 10px", fontSize: T.body }} />
            {q && (
              <button onClick={() => setQ("")} title="Clear search"
                style={{ position: "absolute", right: 6, background: "none", border: "none", color: C.inkFaint, cursor: "pointer", fontSize: T.meta, lineHeight: 1, padding: 2 }}>✕</button>
            )}
          </span>
          <select value={fType} onChange={e => setFType(e.target.value)} style={{ ...inputStyle, width: "auto", padding: "6px 8px", fontSize: 12 }}>
            <option value="">All garment types</option>
            {schema.garmentTypes.map(t => <option key={t} value={t}>{t}</option>)}
          </select>
          <select value={fVendor} onChange={e => setFVendor(e.target.value)} style={{ ...inputStyle, width: "auto", padding: "6px 8px", fontSize: 12 }}>
            <option value="">All vendors</option>
            {schema.vendors.map(v2 => <option key={v2} value={v2}>{v2}</option>)}
          </select>
          <span className="flex items-center gap-1" style={{ fontFamily: FONT, fontSize: 12, color: C.inkSoft }}>
            <select value={fHasField} onChange={e => setFHasField(e.target.value)} style={{ ...inputStyle, width: "auto", padding: "6px 8px", fontSize: 12 }}>
              <option value="">Any field value</option>
              {schema.fields.filter(f => f.visible && !["warp", "weft", "dates", "order"].includes(f.type)).map(f => <option key={f.key} value={f.key}>{f.label}</option>)}
            </select>
            {fHasField && (
              <select value={fHasMode} onChange={e => setFHasMode(e.target.value)} style={{ ...inputStyle, width: "auto", padding: "6px 8px", fontSize: 12 }}>
                <option value="has">has a value</option>
                <option value="missing">is empty</option>
              </select>
            )}
          </span>
          <label className="flex items-center gap-1" style={{ fontFamily: FONT, fontSize: 12, color: C.inkSoft }}
            title="Diff against an older printed list: shows only garments whose stage changed (or that were added) on/after this date.">
            Δ since <input type="date" value={sinceDate} onChange={e => setSinceDate(e.target.value)} style={{ ...inputStyle, width: 140, padding: "5px 7px", fontSize: 12 }} />
          </label>
          {(fType || fVendor || stageFilter || sinceDate || fHasField) && (
            <button onClick={() => { setFType(""); setFVendor(""); setStageFilter(null); setSinceDate(""); setFHasField(""); }}
              style={{ fontFamily: MONO, fontSize: 11, color: C.mark, background: "none", border: "none", cursor: "pointer", textDecoration: "underline", padding: 0 }}>clear filters</button>
          )}
          {(q || fType || fVendor || sinceDate || fHasField) && <span style={{ fontFamily: MONO, fontSize: 11, color: C.inkSoft }}>{filteredEntries.length} of {entries.length}</span>}
        </div>
      )}
      <div style={{ minWidth: 0, maxWidth: "100%", ...(zoomLvl !== 1 ? { zoom: zoomLvl } : {}) }}>
      {dbView === "garments" && (
        <GarmentsTable
          entries={entries} schema={schema} saveSchema={saveSchema} orders={orders} saveEntries={saveEntries}
          deleteEntry={deleteEntry} deleteEntries={deleteEntries} duplicateEntry={duplicateEntry}
          piecesFor={piecesFor} motifsFor={motifsFor} designsFor={designsFor} renderCell={renderCell}
          addRow={addRow} importRows={importRows} clickSort={clickSort} addField={addField}
          toggleFieldVisible={toggleFieldVisible} removeCustomField={removeCustomField} moveField={moveField} setNos={setNos}
          q={q} fType={fType} fVendor={fVendor}
          groupBySet={groupBySet} setGroupBySet={setGroupBySet} dense={dense} setDense={setDense}
          sortKey={sortKey} sortDir={sortDir} stageFilter={stageFilter} setStageFilter={setStageFilter} shownEntries={shownEntries}
          selected={selected} setSelected={setSelected} bulkArm={bulkArm} setBulkArm={setBulkArm}
          bulkField={bulkField} setBulkField={setBulkField} bulkVal={bulkVal} setBulkVal={setBulkVal}
          showImport={showImport} setShowImport={setShowImport} showVendors={showVendors} showReports={showReports} showFields={showFields}
          vendorMeta={vendorMeta} saveVendorMeta={saveVendorMeta} newVendor={newVendor} setNewVendor={setNewVendor}
          reportVendor={reportVendor} setReportVendor={setReportVendor} reportSet={reportSet} setReportSet={setReportSet}
          newFieldName={newFieldName} setNewFieldName={setNewFieldName} newFieldType={newFieldType} setNewFieldType={setNewFieldType}
          newFieldOpts={newFieldOpts} setNewFieldOpts={setNewFieldOpts}
          motifData={motifData} setDbView={setDbView} setToast={setToast} colourUpdates={colourUpdates} setColourUpdates={setColourUpdates}
          sinceDate={sinceDate}
          fieldsPanelRef={fieldsPanelRef}
          weaveDesigns={weaveDesigns} importWeaveExchange={importWeaveExchange} weaveDesignFor={weaveDesignFor} />
      )}
      {toast && (
        <div className="flex items-center gap-2 flex-wrap" style={{ fontFamily: FONT, fontSize: 13, color: C.blue }}>
          <span>{toast}</span>
          {undoDel && trash.length > 0 && (
            <button onClick={undoDelete}
              style={{ fontFamily: FONT, fontSize: 13, fontWeight: 700, color: C.blue, background: "none", border: "none", textDecoration: "underline", cursor: "pointer", padding: "0 2px" }}>
              Undo
            </button>
          )}
        </div>
      )}

      {trash.length > 0 && (
        <div style={{ fontFamily: FONT, fontSize: 12 }}>
          <button onClick={() => setShowTrash(v => !v)}
            style={{ fontFamily: FONT, fontSize: 12, color: C.inkSoft, background: "none", border: "none", cursor: "pointer", padding: "2px 0" }}>
            {showTrash ? "▾" : "▸"} Recently deleted ({trash.length})
          </button>
          {showTrash && (
            <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 12, padding: 12, marginTop: 6 }}>
              <div className="grid gap-1">
                {[...trash].reverse().map(t => (
                  <div key={t.entry.id} className="flex items-center gap-2">
                    <span style={{ color: C.ink, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      #{t.entry.serial} {t.entry.name || <span style={{ color: C.inkSoft }}>unnamed</span>}
                    </span>
                    <span style={{ color: C.inkSoft, fontSize: 11 }}>{relTime(t.at)}</span>
                    <Btn kind="ghost" small onClick={() => restoreFromTrash([t.entry.id])}>Restore</Btn>
                  </div>
                ))}
              </div>
              <div className="flex items-center gap-2" style={{ marginTop: 10, paddingTop: 10, borderTop: `1px solid ${C.border}` }}>
                <Btn kind="ghost" small onClick={() => restoreFromTrash(trash.map(t => t.entry.id))}>Restore all</Btn>
                <div className="flex-1" />
                <Btn kind="danger" small onClick={() => { if (window.confirm(`Permanently delete ${trash.length} garment${trash.length !== 1 ? "s" : ""}? This cannot be undone.`)) { saveTrash([]); setToast("Trash emptied."); } }}>
                  Empty trash
                </Btn>
              </div>
              <div style={{ color: C.inkSoft, marginTop: 8, fontSize: 11 }}>
                Deleted garments are kept here (up to {TRASH_MAX}) and are included in Drive backups, so a restore still works on another device after a backup and restore.
              </div>
            </div>
          )}
        </div>
      )}

      {dbView === "dashboard" && (() => {
        const stages = schema.statuses;
        const lastStage = stages[stages.length - 1];
        const today = new Date().toISOString().slice(0, 10);
        const dueG = entries.filter(e => e.followUpDate && e.followUpDate <= today && e.status !== lastStage)
          .map(e => ({ key: "g" + e.id, label: e.name || "unnamed", vendor: e.vendor, date: e.followUpDate }));
        const dueO = orders.filter(o => o.followUpDate && o.followUpDate <= today && o.status !== "Received")
          .map(o => ({ key: "o" + o.id, label: ("ORD-" + o.serial + " " + (o.name || "")).trim() + " (order)", vendor: o.vendor, date: o.followUpDate }));
        const due = [...dueO, ...dueG];
        const patTotal = entries.reduce((s2, e) => s2 + piecesFor(e).length, 0);
        const staleDays = motifData ? Math.floor((Date.now() - new Date(motifData.fetchedAt).getTime()) / 86400000) : null;
        const card = { background: C.panel, border: `1px solid ${C.border}`, borderRadius: 14, padding: 16 };
        const cardTitle = { fontFamily: MONO, fontSize: 10, letterSpacing: "0.08em", textTransform: "uppercase", color: C.inkSoft, marginBottom: 10 };
        return (
          <div className="grid gap-4">
            {lastEditAt && (!lastPushAt || lastEditAt > lastPushAt) && (
              <div style={{ background: "#FBF3E2", border: `1px solid ${C.gold}`, borderRadius: 10, padding: "10px 14px", fontFamily: FONT, fontSize: 13, color: C.ink }}>
                ☁ Database edited {relTime(lastEditAt)} — changes live only in this browser until you Push to Drive (Library → sync &amp; backup).{lastPushAt ? ` Last backup ${relTime(lastPushAt)}.` : " No backup on record for this browser."}
              </div>
            )}
            {due.length > 0 && (
              <div style={{ background: "#FBEAE4", border: `1px solid ${C.mark}`, borderRadius: 10, padding: "10px 14px" }}>
                <div style={{ fontFamily: FONT, fontSize: 12, fontWeight: 700, color: C.mark, marginBottom: 4 }}>⚠ Follow-ups due</div>
                {due.slice(0, 8).map(d => (
                  <div key={d.key} style={{ fontFamily: FONT, fontSize: 13, color: C.ink }}>{d.label}{d.vendor ? ` — ${d.vendor}` : ""} · due {d.date}</div>
                ))}
              </div>
            )}
            <div style={card}>
              <div style={cardTitle}>Pipeline — tap a stage to open its garments</div>
              <div className="flex gap-2 flex-wrap">
                {stages.map((st, si) => {
                  const n = entries.filter(e => e.status === st).length;
                  const col = STATUS_COLORS[si % STATUS_COLORS.length];
                  return (
                    <button key={st} onClick={() => { setStageFilter(st); setDbView("garments"); }}
                      style={{ fontFamily: FONT, cursor: "pointer", textAlign: "left", minWidth: 90, padding: "10px 14px", borderRadius: 12, borderLeft: `3px solid ${col}`, borderTop: `1px solid ${C.border}`, borderRight: `1px solid ${C.border}`, borderBottom: `1px solid ${C.border}`, background: C.panel2 }}>
                      <div style={{ fontFamily: MONO, fontSize: 20, fontWeight: 700, color: col, lineHeight: 1 }}>{n}</div>
                      <div style={{ fontSize: 11, color: C.inkSoft, marginTop: 3 }}>{st}</div>
                      <div className="flex flex-wrap gap-1" style={{ marginTop: 6, maxWidth: 84 }}>
                        {Array.from({ length: Math.min(n, 12) }).map((_, di) => <span key={di} style={{ width: 6, height: 6, borderRadius: 1.5, background: col, display: "inline-block", opacity: 0.75 }} />)}
                        {n > 12 && <span style={{ fontFamily: MONO, fontSize: 9, color: C.inkSoft }}>+{n - 12}</span>}
                      </div>
                    </button>
                  );
                })}
              </div>
              <div style={{ fontFamily: MONO, fontSize: 11, color: C.inkSoft, marginTop: 10 }}>
                {entries.length} garments · {setNos.length} sets · {patTotal} patterns linked
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div style={card}>
                <div style={cardTitle}>Fabric orders — tap to open</div>
                {orders.length === 0 && <div style={{ fontFamily: FONT, fontSize: 13, color: C.inkSoft }}>No weave runs yet.</div>}
                {orders.slice(0, 5).map(o => {
                  const total = parseFloat(o.totalM) || 0;
                  const alloc = (o.segments || []).reduce((s2, sg) => s2 + Math.max(0, (parseFloat(sg.toM) || 0) - (parseFloat(sg.fromM) || 0)), 0);
                  const col = STATUS_COLORS[ORDER_STAGES.indexOf(o.status || "Designed") % STATUS_COLORS.length];
                  return (
                    <button key={o.id} onClick={() => setDbView("orders")} className="flex items-center gap-2"
                      style={{ width: "100%", background: "none", border: "none", cursor: "pointer", textAlign: "left", padding: "6px 0", borderBottom: `1px solid ${C.border}` }}>
                      <span style={{ fontFamily: MONO, fontSize: 12, fontWeight: 700, color: C.blue }}>ORD-{o.serial}</span>
                      <span style={{ fontFamily: FONT, fontSize: 13, color: C.ink, flex: 1 }}>{o.name || o.vendor || "—"}</span>
                      <span style={{ fontFamily: MONO, fontSize: 11, color: C.inkSoft }}>{alloc.toFixed(0)}/{total || "?"} m</span>
                      <span style={{ fontFamily: FONT, fontSize: 11, fontWeight: 700, color: col }}>{o.status || "Designed"}</span>
                    </button>
                  );
                })}
              </div>
              <div style={card}>
                <div style={cardTitle}>Recent markers</div>
                {dbMarkers.length === 0 && <div style={{ fontFamily: FONT, fontSize: 13, color: C.inkSoft }}>No saved markers yet.</div>}
                {dbMarkers.slice(0, 5).map(m => (
                  <div key={m.id} className="flex items-center gap-2" style={{ padding: "6px 0", borderBottom: `1px solid ${C.border}` }}>
                    <span style={{ fontFamily: FONT, fontSize: 13, color: C.ink, flex: 1 }}>{m.name}</span>
                    <span style={{ fontFamily: MONO, fontSize: 11, color: C.inkSoft }}>{m.usedLen != null ? `${m.usedLen} cm` : "—"}</span>
                    <span style={{ fontFamily: MONO, fontSize: 11, fontWeight: 700, color: m.efficiency >= 70 ? "#2C7A4B" : C.inkSoft }}>{m.efficiency != null ? `${m.efficiency}%` : ""}</span>
                  </div>
                ))}
                <div style={{ fontFamily: MONO, fontSize: 11, color: C.inkSoft, marginTop: 10 }}>
                  ✦ {motifData ? `${motifData.motifs.length} motifs · synced ${staleDays === 0 ? "today" : staleDays + "d ago"}` : "motifs never synced"}
                  {(staleDays == null || staleDays > 7) && <> — <button onClick={syncMotifs} style={{ background: "none", border: "none", color: C.blue, cursor: "pointer", fontFamily: MONO, fontSize: 11, textDecoration: "underline", padding: 0 }}>sync now</button></>}
                </div>
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {(() => {
                // Count GARMENTS per colour, not occurrences. The previous
                // version added one tally per warp AND per weft, then divided
                // by the number of garments — so a single garment whose warp
                // and two wefts were all the same colour contributed 3, and
                // the card could read "101% of garments". A colour is either
                // used on a garment or it isn't, so a Set of garment ids is
                // the honest unit and can never exceed the total.
                //
                // Untouched defaults are skipped too: every garment is created
                // with the default warp colour and no yarn type, so counting
                // those made the top colour whatever newEntry() happened to
                // set, on a studio that hadn't picked any colours yet. A blank
                // type alongside the default colour is the signal for "nobody
                // touched this" — pick the default deliberately and name the
                // yarn, and it counts normally.
                const chosen = (y) => y && y.color && !(y.color === DEFAULT_YARN_COLOR && !(y.type || "").trim());
                const tally = new Map();
                const add = (color, id) => {
                  if (!tally.has(color)) tally.set(color, new Set());
                  tally.get(color).add(id);
                };
                for (const e of entries) {
                  if (chosen(e.warp)) add(e.warp.color, e.id);
                  for (const w of e.weft || []) if (chosen(w)) add(w.color, e.id);
                }
                const top = [...tally.entries()].map(([c, ids]) => [c, ids.size]).sort((a2, b2) => b2[1] - a2[1])[0];
                const pct = top && entries.length ? Math.round((top[1] / entries.length) * 100) : 0;
                return (
                  <div style={card}>
                    <div style={cardTitle}>Most used colour</div>
                    {top ? (
                      <div className="flex items-center gap-3">
                        <span style={{ width: 40, height: 40, borderRadius: R.md, background: top[0], border: `1px solid ${C.border}`, display: "inline-block", flexShrink: 0 }} />
                        <div>
                          <div style={{ fontFamily: MONO, fontSize: T.body, fontWeight: T.bold, color: C.ink }}>{top[0]}</div>
                          <div style={{ fontFamily: FONT, fontSize: T.meta, color: C.inkSoft }}>on {top[1]} of {entries.length} garment{entries.length !== 1 ? "s" : ""} ({pct}%)</div>
                        </div>
                      </div>
                    ) : <div style={{ fontFamily: FONT, fontSize: T.body, color: C.inkSoft }}>No colours chosen yet — the default warp colour doesn't count until you pick one.</div>}
                  </div>
                );
              })()}
              {(() => {
                const tally = new Map();
                for (const e of entries) for (const t of e.garmentTypes || []) tally.set(t, (tally.get(t) || 0) + 1);
                const top = [...tally.entries()].sort((a2, b2) => b2[1] - a2[1])[0];
                const pct = top && entries.length ? Math.round((top[1] / entries.length) * 100) : 0;
                return (
                  <div style={card}>
                    <div style={cardTitle}>Top garment type</div>
                    {top ? (
                      <div>
                        <div style={{ fontFamily: FONT, fontSize: 18, fontWeight: 700, color: C.ink }}>{top[0]}</div>
                        <div style={{ fontFamily: FONT, fontSize: 11, color: C.inkSoft }}>{pct}% of garments · {top[1]} total</div>
                      </div>
                    ) : <div style={{ fontFamily: FONT, fontSize: 13, color: C.inkSoft }}>No garment types set yet.</div>}
                  </div>
                );
              })()}
            </div>
          </div>
        );
      })()}

      {dbView === "board" && (
        <BoardView entries={filteredEntries} totalCount={entries.length} schema={schema} saveSchema={saveSchema} orders={orders} piecesFor={piecesFor}
          boardBy={boardBy} setBoardBy={setBoardBy} boardMode={boardMode} setBoardMode={setBoardMode}
          collapsedRows={collapsedRows} setCollapsedRows={setCollapsedRows}
          moving={moving} setMoving={setMoving} dragRef={dragRef} updateEntry={updateEntry} saveEntries={saveEntries}
          newEntry={newEntry} nextSerial={nextSerial} setDrawerId={setDrawerId} setToast={setToast}
          dense={dense} setDense={setDense}
          weaveDesignFor={weaveDesignFor} />
      )}

      {dbView === "wall" && <WallView entries={filteredEntries} setDrawerId={setDrawerId} />}
      {dbView === "orders" && (
        <OrdersPanel orders={orders} saveOrders={saveOrders} entries={entries} saveEntries={saveEntries}
          vendors={schema.vendors} piecesFor={piecesFor} setToast={setToast} />
      )}

      {dbView === "purchases" && (
        <StockPanel kind="purchases" rows={purchases} saveRows={savePurchases}
          vendors={schema.vendors} entries={entries} setToast={setToast} />
      )}

      {dbView === "inventory" && (
        <StockPanel kind="inventory" rows={inventory} saveRows={saveInventory}
          vendors={schema.vendors} entries={entries} setToast={setToast} />
      )}

      </div>

      {drawerId && (() => {
        const de = entries.find(x => x.id === drawerId);
        if (!de) return null;
        return (
          <DetailDrawer entry={de} schema={schema} orders={orders} pieces={piecesFor(de)} motifs={motifsFor(de)} designs={designsFor(de)}
            onUpdate={patch => updateEntry(de.id, patch)}
            onClose={() => setDrawerId(null)}
            onOpenTable={() => { setQ(de.name || String(de.serial || "")); setDbView("garments"); setDrawerId(null); }}
            addOption={(v, f2) => addFieldOption(f2, v)}
            importWeaveExchange={importWeaveExchange} weaveDesignFor={weaveDesignFor} />
        );
      })()}
    </div>
  );
}

import { useState, useEffect, useMemo, useRef } from "react";
import { C, FONT, MONO, THEMES, THEME_NAMES, applyTheme } from "./theme.js";
import { sDel, sGet, sMerge, sSet } from "./storage.js";
import { UnitContext } from "./units.jsx";
import { Btn } from "./ui.jsx";
import { CaptureWizard } from "./CaptureWizard.jsx";
import { MarkerStudio } from "./MarkerStudio.jsx";
import { PatternDetail } from "./PatternDetail.jsx";
import { FabricsView } from "./FabricsView.jsx";
import { Library } from "./Library.jsx";
import { DatabaseView } from "./Database.jsx";
import { pushPatternSnapshot } from "./drive.js";

export default function PatternStudio() {
  const [view, setView] = useState("library");
  const [index, setIndex] = useState([]);
  const [loading, setLoading] = useState(true);
  const [openId, setOpenId] = useState(null);
  const [toast, setToast] = useState("");
  const [unit, setUnit] = useState("cm");
  const [theme, setTheme] = useState("medium"); // medium is the established look — the default stays put
  const [cloudDirty, setCloudDirty] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const refreshCloudDirty = async () => {
    try {
      const le = await sGet("db-lastEditAt");
      const ds = await sGet("drive-settings");
      setCloudDirty(!!le && (!ds?.lastPushAt || le > ds.lastPushAt));
    } catch { }
  };
  useEffect(() => { refreshCloudDirty(); }, [view]);
  const cloudPush = async () => {
    const ds = await sGet("drive-settings");
    if (!ds?.clientId) { setToast("One-time setup: add your Google Client ID in Library → sync & backup."); setView("library"); return; }
    setPushBusy(true);
    try {
      const { count, mb } = await pushPatternSnapshot(ds.clientId);
      setCloudDirty(false);
      setToast(`Backed up to Drive ✓ — ${count} records, ${mb} MB.`);
    } catch (e) { setToast("Push failed: " + (e.message || "unknown")); }
    setPushBusy(false);
  };

  useEffect(() => {
    (async () => {
      const idx = await sGet("pattern-index");
      setIndex(idx || []);
      setLoading(false);
      const settings = await sGet("app-settings");
      if (settings?.unit) setUnit(settings.unit);
      if (settings?.theme && THEMES[settings.theme]) setTheme(settings.theme);
    })();
  }, []);

  // Write the palette onto the app root whenever it changes. Done as inline
  // custom properties rather than a stylesheet class so it applies before
  // first paint of the subtree and can't be beaten by specificity.
  const rootRef = useRef(null);
  useEffect(() => {
    if (rootRef.current) applyTheme(rootRef.current, theme);
  }, [theme]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  const existingSets = useMemo(() => [...new Set(index.map(p => p.set).filter(Boolean))], [index]);

  // Unsaved-work guard (Task 4b): screens report a dirty label; user-initiated
  // navigation asks before discarding. Programmatic post-save navigation
  // bypasses it via raw setView.
  const dirtyRef = useRef(null);
  const setDirty = (label) => { dirtyRef.current = label; };
  const navTo = (v) => {
    if (dirtyRef.current && !window.confirm("You have unsaved " + dirtyRef.current + ". Leave and discard it?")) return;
    dirtyRef.current = null;
    setView(v);
  };
  useEffect(() => {
    const h = (e) => { if (dirtyRef.current) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, []);

  const handleSaved = (entries) => {
    dirtyRef.current = null;
    sSet("db-lastEditAt", Date.now()).catch(() => { });
    setCloudDirty(true);
    setIndex(i => [...entries, ...i]);
    setView("library");
    setToast(`Saved ${entries.length} piece${entries.length !== 1 ? "s" : ""} — codes ${entries[0].code}${entries.length > 1 ? " to " + entries[entries.length - 1].code : ""}.`);
  };

  // Same storage-write path as handleSaved, but stays on the capture screen —
  // powers "Save & capture next" for batch sessions at the cutting table.
  const handleSavedContinue = (entries) => {
    sSet("db-lastEditAt", Date.now()).catch(() => { });
    setCloudDirty(true);
    setIndex(i => [...entries, ...i]);
    setToast(`Saved ${entries.length} piece${entries.length !== 1 ? "s" : ""} — codes ${entries[0].code}${entries.length > 1 ? " to " + entries[entries.length - 1].code : ""}. Ready for the next garment.`);
  };

  const handleDeleted = async (id, imageId) => {
    const next = index.filter(p => p.id !== id);
    setIndex(next);
    try {
      await sSet("pattern-index", next);
      await sDel("pattern:" + id);
      if (imageId && !next.some(p => p.imageId === imageId)) await sDel("img:" + imageId);
    } catch { }
    setView("library");
    setToast("Pattern deleted.");
  };

  return (
    <UnitContext.Provider value={{ unit, setUnit }}>
    <div ref={rootRef} style={{ minHeight: "100vh", background: C.surface, color: C.ink, ...THEMES[theme] }}>
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Archivo:wght@400;600;700;800&family=IBM+Plex+Mono:wght@400;600;700&display=swap');
        * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
        body { -webkit-font-smoothing: antialiased; }
        button { transition: opacity .15s ease, transform .06s ease; }
        button:active { transform: scale(0.97); }
        button:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible { outline: 2px solid ${C.blue}; outline-offset: 2px; }
        /* Firefox renders the option list against the select's own colours
           rather than the OS scheme, so it needs stating explicitly —
           without this the list stays white in the dark themes even with
           color-scheme set. */
        select option { background: ${C.panel}; color: ${C.ink}; }
        /* Placeholder text defaults to a light grey that vanishes on a dark
           field. */
        input::placeholder, textarea::placeholder { color: ${C.inkFaint}; opacity: 1; }
        /* Native date/colour pickers and checkboxes render their icons from
           the colour scheme; this keeps them legible on dark fields. */
        input[type="date"]::-webkit-calendar-picker-indicator { filter: var(--picker-filter, none); }
        input[type="checkbox"], input[type="date"], select { accent-color: ${C.blue}; }
      `}</style>

      <header style={{ borderBottom: `1px solid ${C.border}`, background: C.panel, position: "sticky", top: 0, zIndex: 30 }}>
        <div className="max-w-5xl mx-auto px-4 py-3 flex items-center justify-between gap-3 flex-wrap">
          <button onClick={() => navTo("library")} style={{ background: "none", border: "none", cursor: "pointer", padding: 0, textAlign: "left" }}>
            <div style={{ fontFamily: FONT, fontWeight: 800, fontSize: 18, letterSpacing: "-0.01em", color: C.ink }}>PATTERN&nbsp;STUDIO</div>
            <div style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.14em", color: C.inkSoft, textTransform: "uppercase" }}>
              capture · detect · nest · print
            </div>
          </button>
          <div className="flex items-center gap-2">
            {/* Ordered by the workflow the tagline already promises —
                capture, detect, nest, print — rather than the arbitrary order
                these were added in. A first-time reader now moves left to
                right through the actual process: Database is where a garment
                starts, Library holds the pieces captured from it, Marker
                nests those pieces, Fabrics is the cloth they're cut from.
                Titles say what each one contains, because "Library" and
                "Database" are indistinguishable until you've opened both. */}
            {[
              ["database", "Database", "Garments, orders, stock — the record of what you're making"],
              ["library", "Library", "Captured pattern pieces, grouped by garment"],
              ["marker", "Marker", "Nest pieces onto a width of cloth before cutting"],
              ["fabrics", "Fabrics", "Cloth swatches and yarn"],
            ].map(([v, t, tip]) => (
              <button key={v} onClick={() => navTo(v)} disabled={v === "marker" && index.length === 0}
                title={v === "marker" && index.length === 0 ? "Capture a pattern first — there's nothing to nest yet" : tip}
                style={{
                  fontFamily: FONT, fontWeight: 600, fontSize: 13, padding: "6px 14px", borderRadius: 999, cursor: "pointer",
                  background: view === v ? C.ink : "transparent", color: view === v ? C.onInk : C.ink,
                  border: `1px solid ${view === v ? C.ink : C.border}`,
                  opacity: v === "marker" && index.length === 0 ? 0.4 : 1,
                }}>
                {t}
              </button>
            ))}
            {/* Destinations on the left of this rule, things that DO something
                on the right. They were interleaved as identical pills, so
                "+ Capture" and "Push" read as two more places to go. */}
            <span style={{ width: 1, height: 22, background: C.border, margin: "0 4px" }} />
            <Btn kind="blue" small onClick={() => navTo("capture")}>+ Capture</Btn>
            <button onClick={cloudPush} disabled={pushBusy}
              title={cloudDirty ? "Unpushed changes — back up to Drive now" : "Backed up — push again anytime"}
              style={{ position: "relative", fontFamily: FONT, fontWeight: 600, fontSize: 13, padding: "6px 12px", borderRadius: 999, cursor: pushBusy ? "default" : "pointer", background: "transparent", color: C.ink, border: `1px solid ${cloudDirty ? "#D9A441" : C.border}`, opacity: pushBusy ? 0.55 : 1 }}>
              {pushBusy ? "☁ …" : "☁ Push"}
              {cloudDirty && !pushBusy && <span style={{ position: "absolute", top: 3, right: 5, width: 8, height: 8, borderRadius: "50%", background: "#D9A441" }} />}
            </button>
            <span style={{ width: 1, height: 22, background: C.border, margin: "0 4px" }} />
            <span className="flex items-center gap-1" title="Display brightness — Medium is the studio default"
              style={{ background: C.chalk, border: `1px solid ${C.border}`, borderRadius: 999, padding: 2 }}>
              {THEME_NAMES.map(t2 => (
                <button key={t2}
                  onClick={() => { setTheme(t2); sMerge("app-settings", { theme: t2 }).catch(() => { }); }}
                  title={t2[0].toUpperCase() + t2.slice(1)}
                  aria-label={`${t2} theme`} aria-pressed={theme === t2}
                  style={{ fontFamily: MONO, fontSize: 11, lineHeight: 1, padding: "4px 7px", borderRadius: 999, cursor: "pointer", border: "none", background: theme === t2 ? C.ink : "transparent", color: theme === t2 ? C.panel : C.inkSoft }}>
                  {t2 === "light" ? "☀" : t2 === "medium" ? "◐" : "☾"}
                </button>
              ))}
            </span>
            <div style={{ fontFamily: MONO, fontSize: 11, color: C.inkSoft, marginLeft: 4 }}>v20</div>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-6">
        {view === "library" && (
          <Library index={index} loading={loading}
            onNew={() => navTo("capture")}
            onMarker={() => navTo("marker")}
            onDelete={handleDeleted}
            onOpen={(id) => { setOpenId(id); setView("detail"); }} />
        )}
        {view === "capture" && (
          <CaptureWizard existingIndex={index} existingSets={existingSets}
            onSaved={handleSaved} onSavedContinue={handleSavedContinue} onCancel={() => navTo("library")} onDirty={setDirty} />
        )}
        {view === "detail" && openId && (
          <PatternDetail id={openId} onBack={() => setView("library")} onDeleted={handleDeleted}
            onUpdated={(entry) => setIndex(ix => ix.map(p => p.id === entry.id ? { ...p, ...entry } : p))} />
        )}
        {view === "marker" && <MarkerStudio index={index} onBack={() => navTo("library")} onDirty={setDirty} />}
        {view === "fabrics" && <FabricsView />}
        {view === "database" && <DatabaseView index={index} />}
      </main>

      {toast && (
        <div style={{
          position: "fixed", bottom: 20, left: "50%", transform: "translateX(-50%)",
          background: C.ink, color: C.onInk, fontFamily: FONT, fontSize: 13,
          padding: "10px 18px", borderRadius: 999, boxShadow: "0 4px 18px rgba(0,0,0,0.25)",
        }}>{toast}</div>
      )}
    </div>
    </UnitContext.Provider>
  );
}

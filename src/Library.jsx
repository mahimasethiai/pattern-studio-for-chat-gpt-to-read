import { useState, useEffect, useRef, useMemo } from "react";
import { C, FONT, MONO } from "./theme.js";
import { bbox } from "./geometry.js";
import { buildLabelsHTML, downloadBlob, pieceSvgFromIndexEntry, setSummaryHTML } from "./exports.js";
import { driveDownload, driveFindFile, driveUpload, gatherPatternData, pushPatternSnapshot } from "./drive.js";
import { AI_PROVIDERS } from "./ai.js";
import { sGet, sMerge, sSet } from "./storage.js";
import { fmtUnit, unitLabel, useUnit } from "./units.jsx";
import { garmentForPattern, garmentLabel } from "./links.js";
import { Btn, Field, inputStyle } from "./ui.jsx";

export function Thumb({ outlineCm, size = 110 }) {
  if (!outlineCm || outlineCm.length < 3) return <div style={{ height: size }} />;
  const b = bbox(outlineCm);
  const w = b.maxX - b.minX || 1, h = b.maxY - b.minY || 1;
  const pad = Math.max(w, h) * 0.08;
  return (
    <svg viewBox={`${b.minX - pad} ${b.minY - pad} ${w + 2 * pad} ${h + 2 * pad}`}
      style={{ width: "100%", height: size, display: "block", background: C.mat, borderRadius: 8 }}>
      <polygon points={outlineCm.map(p => p.join(",")).join(" ")}
        fill="rgba(242,239,230,0.18)" stroke={C.chalk} strokeWidth={Math.max(w, h) / 90}
        strokeLinejoin="round" strokeDasharray={`${Math.max(w, h) / 30} ${Math.max(w, h) / 60}`} />
    </svg>
  );
}


export function Library({ index, onOpen, onNew, onMarker, onDelete, loading }) {
  const { unit, setUnit } = useUnit();
  const [q, setQ] = useState("");
  const [drive, setDrive] = useState({ clientId: "", folderId: "" });
  const [showSettings, setShowSettings] = useState(false);
  const [busyMsg, setBusyMsg] = useState("");
  const [deleteArm, setDeleteArm] = useState(null);
  const restoreRef = useRef(null);

  const [aiProv, setAiProv] = useState("claude");
  const [dbGarments, setDbGarments] = useState([]);

  useEffect(() => { (async () => {
    const d = await sGet("drive-settings");
    if (d) setDrive({ clientId: d.clientId || "", folderId: d.folderId || "" });
    const ai = await sGet("ai-settings");
    if (ai?.provider) setAiProv(ai.provider);
    setDbGarments((await sGet("db-entries")) || []);
  })(); }, []);

  useEffect(() => {
    if (!deleteArm) return;
    const t = setTimeout(() => setDeleteArm(null), 2600);
    return () => clearTimeout(t);
  }, [deleteArm]);

  const saveDrive = async () => {
    await sSet("drive-settings", drive).catch(() => { });
    setBusyMsg("Drive settings saved.");
  };

  // Gathering lives in drive.js now — ONE list of what a backup contains,
  // shared with the header ☁ Push so the two can never drift apart.
  const gatherAll = gatherPatternData;

  const backup = async () => {
    setBusyMsg("Building backup…");
    try {
      const data = await gatherAll();
      downloadBlob(`pattern-studio-backup-${new Date().toISOString().slice(0, 10)}.json`, "application/json", JSON.stringify(data));
      setBusyMsg("Backup downloaded — " + Object.keys(data).length + " records. Keep it somewhere safe.");
    } catch (e) { setBusyMsg("Backup failed: " + (e.message || "unknown error")); }
  };

  // Task 3 — shared Drive folder convention: both apps use one folder named
  // TextileStudioData; Motif Studio writes motif-studio-snapshot.json there
  // and reads pattern-studio-snapshot.json to import markers directly.
  const SYNC_NAME = "pattern-studio-snapshot.json";
  const OLD_SYNC_NAME = "pattern-studio-sync.json"; // graceful migration
  const SYNC_FOLDER = "TextileStudioData";

  const pushSync = async () => {
    if (!drive.clientId) { setShowSettings(true); setBusyMsg("Add your Google Client ID below first (one-time setup)."); return; }
    setBusyMsg("Syncing up to Drive…");
    try {
      const { count, mb } = await pushPatternSnapshot(drive.clientId);
      setBusyMsg("Pushed to Drive ✓ (" + count + " records, " + mb + " MB) — Pull on your other device to continue there.");
    } catch (e) { setBusyMsg("Sync: " + (e.message || "push failed")); }
  };

  const pullSync = async () => {
    if (!drive.clientId) { setShowSettings(true); setBusyMsg("Add your Google Client ID below first (one-time setup)."); return; }
    setBusyMsg("Looking for the sync file on Drive…");
    try {
      let f = await driveFindFile(drive.clientId, SYNC_NAME);
      if (!f) f = await driveFindFile(drive.clientId, OLD_SYNC_NAME); // pre-rename snapshots still restore
      if (!f) { setBusyMsg("No sync file found — press Push on the device that has your data first."); return; }
      const text = await driveDownload(drive.clientId, f.id);
      const parsed = JSON.parse(text);
      const entries = Object.entries(parsed.data || parsed);
      for (const [k, v] of entries) await window.storage.set(k, v);
      setBusyMsg("Pulled " + entries.length + " records — reloading…");
      setTimeout(() => window.location.reload(), 900);
    } catch (e) { setBusyMsg("Sync: " + (e.message || "pull failed")); }
  };

  const restore = async (f) => {
    if (!f) return;
    setBusyMsg("Restoring…");
    try {
      const data = JSON.parse(await f.text());
      const entries = Object.entries(data);
      for (const [k, v] of entries) await window.storage.set(k, v);
      setBusyMsg("Restored " + entries.length + " records — reloading…");
      setTimeout(() => window.location.reload(), 800);
    } catch (e) { setBusyMsg("Restore failed: " + (e.message || "not a valid backup file")); }
  };

  const sendSetToDrive = async (groupName, groupPieces) => {
    if (!drive.clientId) {
      setShowSettings(true);
      setBusyMsg("Add your Google Client ID below first (one-time setup), then retry.");
      return;
    }
    try {
      setBusyMsg("Uploading " + (groupPieces.length + 1) + " files to Drive…");
      for (const p of groupPieces) {
        await driveUpload(drive.clientId, drive.folderId,
          `${p.code || p.id} ${p.name || ""}.svg`.trim(), "image/svg+xml", pieceSvgFromIndexEntry(p));
      }
      await driveUpload(drive.clientId, drive.folderId, `${groupName} — summary.html`, "text/html", setSummaryHTML(groupName, groupPieces));
      setBusyMsg("Uploaded to Drive ✓ — " + groupPieces.length + " true-size SVGs + a printable summary.");
    } catch (e) { setBusyMsg("Drive: " + (e.message || "upload failed")); }
  };
  const shown = index.filter(p => {
    const hay = `${p.code || ""} ${p.name} ${p.garment} ${p.piece} ${p.size} ${p.set}`.toLowerCase();
    return hay.includes(q.toLowerCase());
  });
  // Grouping key: the real Database link wins when a piece has one (this is
  // what Marker Studio, Database, and the backbone hooks all key off) —
  // falling back to the older free-text "set" label, then "Ungrouped". A
  // piece linked to a garment but never given a set name used to fall
  // through to Ungrouped even though it WAS linked; this is the fix.
  const groupKeyFor = (p) => {
    const g = garmentForPattern(dbGarments, p);
    if (g) return garmentLabel(g);
    return p.set || "Ungrouped pieces";
  };
  const groups = useMemo(() => {
    const g = new Map();
    for (const p of shown) {
      const key = groupKeyFor(p);
      if (!g.has(key)) g.set(key, []);
      g.get(key).push(p);
    }
    // linked-garment groups first (real data), then set-named groups, then Ungrouped last
    return [...g.entries()].sort((a, b) => {
      const rank = (k) => k.startsWith("#") ? 0 : k === "Ungrouped pieces" ? 2 : 1;
      return rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0]);
    });
  }, [shown, dbGarments]);
  const totalArea = shown.reduce((s, p) => s + (p.areaCm2 || 0), 0);

  return (
    <div>
      <div className="flex items-end justify-between flex-wrap gap-3 mb-4">
        <div>
          <h2 style={{ fontFamily: FONT, fontWeight: 700, fontSize: 22, color: C.ink }}>Pattern library</h2>
          <div style={{ fontFamily: MONO, fontSize: 12, color: C.inkSoft }}>
            {index.length} piece{index.length !== 1 ? "s" : ""}{shown.length !== index.length ? ` · ${shown.length} shown` : ""} · {(totalArea / 10000).toFixed(2)} m² of pattern
          </div>
        </div>
      </div>
      {index.length > 0 && (
        <div style={{ fontFamily: FONT, fontSize: 12, color: C.inkSoft, marginBottom: 12 }}>
          Capture saves pieces here. When you're ready to cut fabric, take them to <b style={{ color: C.ink }}>Marker</b> to nest them onto cloth.
        </div>
      )}

      {index.length > 0 && (
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search code, name, garment, piece, set…"
          style={{ ...inputStyle, maxWidth: 340, marginBottom: 16 }} />
      )}

      {loading ? (
        <div style={{ fontFamily: FONT, color: C.inkSoft, padding: 60, textAlign: "center" }}>Loading your library…</div>
      ) : index.length === 0 ? (
        <div style={{ border: `2px dashed ${C.border}`, borderRadius: 14, padding: 50, textAlign: "center", background: C.panel }}>
          <div style={{ fontFamily: FONT, fontSize: 16, fontWeight: 600, color: C.ink }}>The cutting table is clear.</div>
          <div style={{ fontFamily: FONT, fontSize: 13, color: C.inkSoft, marginTop: 6, marginBottom: 16 }}>
            Lay out a garment's pieces on a contrasting surface with an A4 sheet, and capture them in one photo — auto-detect does the tracing.
          </div>
          <Btn kind="blue" onClick={onNew}>Capture first patterns</Btn>
        </div>
      ) : (
        <div className="grid gap-6">
          {groups.map(([setName, pieces]) => (
            <div key={setName}>
              <div className="flex items-baseline gap-3 mb-2 flex-wrap">
                <div style={{ fontFamily: FONT, fontWeight: 700, fontSize: 15, color: C.ink }}>{setName}</div>
                <div style={{ fontFamily: MONO, fontSize: 11, color: C.inkSoft }}>
                  {pieces.length} piece{pieces.length !== 1 ? "s" : ""} · {(pieces.reduce((s, p) => s + p.areaCm2, 0) / 10000).toFixed(2)} m²
                </div>
                <div className="flex-1" />
                <Btn kind="ghost" small onClick={() => {
                  downloadBlob(`${setName} — labels.html`, "text/html", buildLabelsHTML(setName, pieces));
                  setBusyMsg(`Labels downloaded — open the file and print. Cut along the dashed lines and pin/tape to each piece.`);
                }}>🏷 Print labels</Btn>
                <Btn kind="ghost" small onClick={() => sendSetToDrive(setName, pieces)}>→ Drive</Btn>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {pieces.map(p => (
                  <div key={p.id} style={{ position: "relative" }}>
                    <button onClick={() => onOpen(p.id)}
                      style={{ width: "100%", textAlign: "left", background: C.panel, border: `1px solid ${C.border}`, borderRadius: 14, padding: 12, cursor: "pointer" }}>
                      <Thumb outlineCm={p.outlineCm} />
                      <div className="flex items-baseline gap-2" style={{ marginTop: 10 }}>
                        {p.code && <span style={{ fontFamily: MONO, fontSize: 11, color: C.blue }}>{p.code}</span>}
                        <span style={{ fontFamily: FONT, fontWeight: 700, fontSize: 15, color: C.ink }}>{p.name}</span>
                      </div>
                      {p.status && (
                        <div style={{ fontFamily: MONO, fontSize: 10, marginTop: 2, letterSpacing: "0.05em", color: p.status === "verified" ? "#2C7A4B" : C.gold }}>
                          {p.status === "verified" ? "● VERIFIED" : "● DRAFT"}
                        </div>
                      )}
                      <div style={{ fontFamily: FONT, fontSize: 12, color: C.inkSoft }}>
                        {[p.garment, p.piece, p.size && `size ${p.size}`].filter(Boolean).join(" · ") || "—"}
                      </div>
                      <div style={{ fontFamily: MONO, fontSize: 12, color: C.blue, marginTop: 6 }}>{fmtUnit(p.widthCm, unit)} × {fmtUnit(p.heightCm, unit)} {unitLabel(unit)}</div>
                    </button>
                    <button onClick={() => deleteArm === p.id ? onDelete(p.id, p.imageId) : setDeleteArm(p.id)}
                      title="Delete this pattern"
                      style={{
                        position: "absolute", top: 8, right: 8, borderRadius: 8, border: "none", cursor: "pointer",
                        padding: "3px 9px", fontFamily: FONT, fontSize: 11, fontWeight: 600,
                        background: deleteArm === p.id ? C.mark : "rgba(35,34,28,0.55)", color: "#fff",
                      }}>
                      {deleteArm === p.id ? "Delete?" : "✕"}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {!loading && (
        <div style={{ marginTop: 28, background: C.panel, border: `1px solid ${C.border}`, borderRadius: 14, padding: 16 }}>
          <button onClick={() => setShowSettings(v => !v)}
            style={{ background: "none", border: "none", padding: 0, cursor: "pointer", fontFamily: MONO, fontSize: 11, letterSpacing: "0.1em", textTransform: "uppercase", color: C.inkSoft }}>
            ⚙ Settings, sync & backup {showSettings ? "▾" : "▸"}
          </button>
          {busyMsg && <div style={{ fontFamily: FONT, fontSize: 13, color: C.blue, marginTop: 8 }}>{busyMsg}</div>}
          {showSettings && (
            <div className="grid gap-4 mt-3">
              <div className="flex items-center gap-3 flex-wrap" style={{ borderBottom: `1px solid ${C.border}`, paddingBottom: 14 }}>
                <span style={{ fontFamily: MONO, fontSize: 11, letterSpacing: "0.08em", textTransform: "uppercase", color: C.inkSoft }}>Units</span>
                {["cm", "in", "mm"].map(u => (
                  <button key={u} onClick={() => { setUnit(u); sMerge("app-settings", { unit: u }).catch(() => { }); }}
                    style={{
                      fontFamily: FONT, fontWeight: 600, fontSize: 13, padding: "6px 14px", borderRadius: 999, cursor: "pointer",
                      background: unit === u ? C.ink : "transparent", color: unit === u ? C.onInk : C.ink, border: `1px solid ${unit === u ? C.ink : C.border}`,
                    }}>{u === "cm" ? "Centimetres" : u === "in" ? "Inches" : "Millimetres"}</button>
                ))}
                <span style={{ fontFamily: FONT, fontSize: 12, color: C.inkSoft }}>Affects display and typing everywhere. Areas stay in m² regardless.</span>
              </div>
              <div className="flex gap-2 flex-wrap">
                <Btn kind="blue" small onClick={pushSync}>☁ Push sync to Drive</Btn>
                <Btn kind="blue" small onClick={pullSync}>☁ Pull sync from Drive</Btn>
                <Btn kind="ghost" small onClick={backup}>⬇ Backup file</Btn>
                <input ref={restoreRef} type="file" accept="application/json" className="hidden" onChange={e => restore(e.target.files?.[0])} />
                <Btn kind="ghost" small onClick={() => restoreRef.current?.click()}>⬆ Restore file</Btn>
              </div>
              <div style={{ fontFamily: FONT, fontSize: 12, color: C.inkSoft }}>
                <b style={{ color: C.ink }}>Laptop ↔ phone sync:</b> finish work on one device → Push. Before starting on the other → Pull. One file (pattern-studio-sync.json) in your Drive; last push wins, so work on one device at a time. Uses the same Google Client ID below. Backup/Restore do the same via a downloaded file — keep one after big digitizing sessions.
              </div>
              <div className="grid gap-3 sm:grid-cols-2" style={{ borderTop: `1px solid ${C.border}`, paddingTop: 14 }}>
                <Field label="Google Drive — Client ID">
                  <input style={inputStyle} value={drive.clientId} placeholder="xxxx.apps.googleusercontent.com" onChange={e => setDrive({ ...drive, clientId: e.target.value })} />
                </Field>
                <Field label="Drive folder ID (optional)">
                  <input style={inputStyle} value={drive.folderId} placeholder="the long ID in the folder's URL" onChange={e => setDrive({ ...drive, folderId: e.target.value })} />
                </Field>
                <Field label="AI model for piece identification">
                  <select style={inputStyle} value={aiProv} onChange={e => { setAiProv(e.target.value); sSet("ai-settings", { provider: e.target.value }).catch(() => { }); }}>
                    {AI_PROVIDERS.map(pv => <option key={pv.id} value={pv.id}>{pv.label}</option>)}
                  </select>
                </Field>
              </div>
              <div style={{ fontFamily: FONT, fontSize: 12, color: C.inkSoft }}>
                One-time Drive setup: console.cloud.google.com → create a project → search & enable "Google Drive API" → Credentials → Create credentials → OAuth client ID → Web application → under Authorised JavaScript origins add your site URL (https://…pages.dev) → copy the Client ID here and save. Uploads use the drive.file scope, so the app can only ever see files it created itself. Then use "→ Drive" on any set or marker.
              </div>
              <div className="flex gap-2">
                <Btn kind="ghost" small onClick={saveDrive}>Save Drive settings</Btn>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ============================================================
   APP
   ============================================================ */

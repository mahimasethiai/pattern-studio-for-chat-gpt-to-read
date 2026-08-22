let gisLoading = null;

export function loadGIS() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (!gisLoading) gisLoading = new Promise((res, rej) => {
    const sc = document.createElement("script");
    sc.src = "https://accounts.google.com/gsi/client";
    sc.onload = res; sc.onerror = () => rej(new Error("Couldn't load Google sign-in — check your connection"));
    document.head.appendChild(sc);
  });
  return gisLoading;
}


let driveToken = null, driveTokenExp = 0;

export async function getDriveToken(clientId) {
  if (driveToken && Date.now() < driveTokenExp - 60000) return driveToken;
  await loadGIS();
  return new Promise((res, rej) => {
    const tc = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: "https://www.googleapis.com/auth/drive.file",
      callback: (t) => {
        if (t.error) return rej(new Error(t.error_description || t.error));
        driveToken = t.access_token;
        driveTokenExp = Date.now() + (parseInt(t.expires_in) || 3600) * 1000;
        res(driveToken);
      },
      error_callback: (e) => rej(new Error(e?.message || "Google sign-in was closed")),
    });
    tc.requestAccessToken();
  });
}


export async function driveUpload(clientId, folderId, name, mime, content) {
  const token = await getDriveToken(clientId);
  const meta = { name, ...(folderId ? { parents: [folderId] } : {}) };
  const boundary = "ps" + Date.now().toString(36);
  const body =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n` +
    `--${boundary}\r\nContent-Type: ${mime}\r\n\r\n${content}\r\n--${boundary}--`;
  const r = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart", {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": `multipart/related; boundary=${boundary}` },
    body,
  });
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    throw new Error(j.error?.message || "Drive upload failed (" + r.status + ")");
  }
  return await r.json();
}


export async function driveFindFile(clientId, name) {
  const token = await getDriveToken(clientId);
  const q = encodeURIComponent(`name='${name}' and trashed=false`);
  const r = await fetch(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,modifiedTime)`, {
    headers: { Authorization: "Bearer " + token },
  });
  if (!r.ok) throw new Error("Drive search failed (" + r.status + ")");
  const j = await r.json();
  return j.files?.[0] || null;
}


export async function driveUpdateFile(clientId, fileId, mime, content) {
  const token = await getDriveToken(clientId);
  const r = await fetch(`https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=media`, {
    method: "PATCH",
    headers: { Authorization: "Bearer " + token, "Content-Type": mime },
    body: content,
  });
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    throw new Error(j.error?.message || "Drive update failed (" + r.status + ")");
  }
  return await r.json();
}


export async function driveDownload(clientId, fileId) {
  const token = await getDriveToken(clientId);
  const r = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`, {
    headers: { Authorization: "Bearer " + token },
  });
  if (!r.ok) throw new Error("Drive download failed (" + r.status + ")");
  return await r.text();
}


export async function driveEnsureFolder(clientId, name) {
  const token = await getDriveToken(clientId);
  const q = encodeURIComponent(`name='${name}' and mimeType='application/vnd.google-apps.folder' and trashed=false`);
  let r = await fetch(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id)`, {
    headers: { Authorization: "Bearer " + token },
  });
  if (!r.ok) throw new Error("Drive folder search failed (" + r.status + ")");
  const j = await r.json();
  if (j.files?.length) return j.files[0].id;
  r = await fetch("https://www.googleapis.com/drive/v3/files", {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ name, mimeType: "application/vnd.google-apps.folder" }),
  });
  if (!r.ok) throw new Error("Drive folder create failed (" + r.status + ")");
  return (await r.json()).id;
}


/* ---- shared snapshot push: ONE path used by the header button and Library ---- */

import { sGet, sSet } from "./storage.js";

export const SYNC_NAME = "pattern-studio-snapshot.json";
export const SYNC_FOLDER = "TextileStudioData";

// Resumable upload — the simple/multipart endpoints cap at 5 MB and pattern
// snapshots carry photos, so large pushes MUST go through a session.
export async function driveUploadResumable(clientId, { fileId, folderId, name, mime, content }) {
  const token = await getDriveToken(clientId);
  const meta = fileId ? { name } : { name, ...(folderId ? { parents: [folderId] } : {}) };
  const init = await fetch(fileId
    ? `https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=resumable`
    : "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable", {
    method: fileId ? "PATCH" : "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json; charset=UTF-8" },
    body: JSON.stringify(meta),
  });
  if (!init.ok) throw new Error("Drive session failed (" + init.status + ")");
  const loc = init.headers.get("Location");
  if (!loc) throw new Error("Drive didn't open an upload session");
  const r = await fetch(loc, { method: "PUT", headers: { "Content-Type": mime }, body: content });
  if (!r.ok) throw new Error("Drive upload failed (" + r.status + ")");
  return await r.json();
}

// Everything this app stores. Normal path lists ALL keys; the fallback (when
// list() is unavailable) must name every key family the app writes — an
// incomplete backup is worse than none, so keep this in step with new keys.
export async function gatherPatternData() {
  let keys = [];
  try { const r = await window.storage.list(""); keys = r.keys || []; } catch { }
  if (!keys.length) {
    keys = ["pattern-index", "marker-list", "fabric-list", "last-calibration", "ai-settings", "drive-settings",
      "db-entries", "db-orders", "db-schema", "db-vendor-meta", "motif-cache", "garment-groups", "grain-policy",
      "db-lastEditAt", "db-purchases", "db-inventory", "db-weave-designs", "app-settings",
      "db-trash"]; // recently-deleted garments — unprotected here would make "restore after a backup" false
    const pi = await sGet("pattern-index");
    if (pi) for (const p of pi) { keys.push("pattern:" + p.id); if (p.imageId) keys.push("img:" + p.imageId); }
    const ml = await sGet("marker-list");
    if (ml) for (const m of ml) keys.push("marker:" + m.id);
    const fl = await sGet("fabric-list");
    if (fl) for (const f of fl) if (f.hasImg) keys.push("fabimg:" + f.id);
    const wd = await sGet("db-weave-designs");
    if (wd) for (const w of wd) keys.push("weave-exchange:" + w.designId);
  }
  const data = {};
  for (const k of [...new Set(keys)]) {
    try { const r = await window.storage.get(k); if (r) data[k] = r.value; } catch { }
  }
  return data;
}

// Gather → resumable upload → stamp lastPushAt (settings MERGED, never
// overwritten). The stamp is what clears the header dot and dashboard banner.
export async function pushPatternSnapshot(clientId) {
  const data = await gatherPatternData();
  const content = JSON.stringify({ savedAt: new Date().toISOString(), data });
  const existing = await driveFindFile(clientId, SYNC_NAME);
  let folderId = null;
  if (!existing) folderId = await driveEnsureFolder(clientId, SYNC_FOLDER);
  await driveUploadResumable(clientId, { fileId: existing && existing.id, folderId, name: SYNC_NAME, mime: "application/json", content });
  const ds = (await sGet("drive-settings")) || {};
  await sSet("drive-settings", { ...ds, lastPushAt: Date.now() }).catch(() => { });
  return { count: Object.keys(data).length, mb: (content.length / 1048576).toFixed(1) };
}

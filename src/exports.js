import { bbox } from "./geometry.js";

export function downloadBlob(name, mime, content) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}


export function buildTrueSizeSVG(wCm, hCm, inner, title) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${(wCm * 10).toFixed(1)}mm" height="${(hCm * 10).toFixed(1)}mm" viewBox="0 0 ${wCm} ${hCm}">
<title>${title}</title>
<!-- Units: 1 SVG unit = 1 cm. Print or plot at 100% scale. -->
${inner}
</svg>`;
}


export function buildTiledPrintHTML(wCm, hCm, inner, title, pageKey) {
  const PAGES = { A4: { pw: 19.0, ph: 27.7, css: "A4" }, A3: { pw: 27.7, ph: 40.0, css: "A3" } };
  const { pw, ph, css } = PAGES[pageKey];
  const OV = 1.0;
  const cols = Math.max(1, Math.ceil((wCm - OV) / (pw - OV)));
  const rows = Math.max(1, Math.ceil((hCm - OV) / (ph - OV)));
  let pages = "";
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x0 = c * (pw - OV), y0 = r * (ph - OV);
      pages += `<div class="pg"><svg width="${pw}cm" height="${ph}cm" viewBox="${x0} ${y0} ${pw} ${ph}">
<g>${inner}</g>
<rect x="${x0}" y="${y0}" width="${pw}" height="${ph}" fill="none" stroke="#999" stroke-width="0.03" stroke-dasharray="0.3 0.2"/>
<line x1="${x0}" y1="${y0 + 0.6}" x2="${x0 + 5}" y2="${y0 + 0.6}" stroke="#000" stroke-width="0.06"/>
<text x="${x0 + 0.1}" y="${y0 + 0.5}" font-size="0.42" font-family="monospace">5 cm check — Row ${r + 1} / Col ${c + 1} — ${title}</text>
</svg></div>`;
    }
  }
  return `<!doctype html><html><head><meta charset="utf-8"><title>${title} — tiled ${pageKey}</title>
<style>@page{size:${css};margin:10mm} body{margin:0;font-family:sans-serif} .pg{page-break-after:always} svg{display:block} .info{padding:24px;max-width:640px}</style>
</head><body>
<div class="pg info"><h2>${title}</h2>
<p><b>Print at 100% / Actual size.</b> Do not use "fit to page". After printing, measure the 5&nbsp;cm bar on any page — it must be exactly 5&nbsp;cm.</p>
<p>${cols} column${cols > 1 ? "s" : ""} × ${rows} row${rows > 1 ? "s" : ""} = ${cols * rows} pages (${pageKey}). Pages overlap by 1&nbsp;cm — align the dashed frames and tape.</p>
<svg width="6cm" height="6cm" viewBox="0 0 6 6"><rect x="0.5" y="0.5" width="5" height="5" fill="none" stroke="#000" stroke-width="0.06"/><text x="3" y="3.2" text-anchor="middle" font-size="0.5">5 × 5 cm</text></svg>
</div>
${pages}
<script>window.onload=()=>setTimeout(()=>window.print(),400)</script>
</body></html>`;
}


export function outlineToSvgPath(cmPts) {
  return cmPts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(2)} ${p[1].toFixed(2)}`).join(" ") + " Z";
}

/* ================= Google Drive (optional) =================
   Client-side OAuth via Google Identity Services. Scope is
   drive.file: the app can only see files it created itself. */


export function pieceSvgFromIndexEntry(p) {
  const b = bbox(p.outlineCm);
  const norm = p.outlineCm.map(q => [q[0] - b.minX + 1, q[1] - b.minY + 1]);
  const wCm = b.maxX - b.minX + 2, hCm = b.maxY - b.minY + 2;
  let inner = `<path d="${outlineToSvgPath(norm)}" fill="none" stroke="#000" stroke-width="0.06"/>`;
  inner += `<text x="${(wCm / 2).toFixed(1)}" y="${(hCm / 2).toFixed(1)}" text-anchor="middle" font-size="1.6" font-family="monospace">${p.code || ""} ${p.name || ""}</text>`;
  return buildTrueSizeSVG(wCm, hCm, inner, `${p.code || ""} ${p.name || ""}`);
}


export function buildLabelsHTML(groupName, pieces) {
  const cards = pieces.map(p => {
    const b = p.outlineCm && p.outlineCm.length >= 3 ? bbox(p.outlineCm) : null;
    let svg = "";
    if (b) {
      const w = (b.maxX - b.minX) || 1, h = (b.maxY - b.minY) || 1;
      const pad = Math.max(w, h) * 0.12;
      svg = `<svg viewBox="${(b.minX - pad).toFixed(1)} ${(b.minY - pad).toFixed(1)} ${(w + 2 * pad).toFixed(1)} ${(h + 2 * pad).toFixed(1)}" class="mini">
        <polygon points="${p.outlineCm.map(q => q.join(",")).join(" ")}" fill="none" stroke="#23221C" stroke-width="${(Math.max(w, h) / 55).toFixed(2)}"/>
      </svg>`;
    }
    const cutLine = `Cut ${p.cutQty || 1}${p.mirror ? " · mirrored pair" : ""}`;
    return `<div class="lbl">
      <div class="mini-wrap">${svg}</div>
      <div class="code">${p.code || ""}</div>
      <div class="name">${p.name || ""}</div>
      <div class="meta">${[p.piece, p.size && ("size " + p.size)].filter(Boolean).join(" · ") || "&nbsp;"}</div>
      <div class="cut">${cutLine}</div>
      <div class="set">${groupName}</div>
    </div>`;
  }).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>${groupName} — labels</title>
<style>
  @page { size: A4; margin: 8mm; }
  * { box-sizing: border-box; }
  body { font-family: sans-serif; margin: 0; }
  .grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 4mm; }
  .lbl { border: 1.5px dashed #999; border-radius: 4px; padding: 10px 12px; min-height: 4.6cm; position: relative; break-inside: avoid; }
  .code { font-family: monospace; font-weight: 700; font-size: 16px; color: #3D5AC8; }
  .name { font-weight: 700; font-size: 15px; margin-top: 1px; }
  .meta { font-size: 11px; color: #666; margin-top: 2px; }
  .cut { font-size: 12px; font-weight: 600; margin-top: 8px; }
  .set { font-size: 9px; color: #aaa; position: absolute; bottom: 6px; left: 12px; }
  .mini-wrap { position: absolute; top: 6px; right: 8px; width: 62px; height: 62px; }
  .mini { width: 100%; height: 100%; }
</style></head><body>
<div class="grid">${cards}</div>
<script>window.onload=()=>setTimeout(()=>window.print(),300)</script>
</body></html>`;
}


export function setSummaryHTML(setName, pieces) {
  const rows = pieces.map(p =>
    `<tr><td>${p.code || ""}</td><td>${p.name || ""}</td><td>${p.piece || ""}</td><td>${p.widthCm} × ${p.heightCm} cm</td><td>${(p.areaCm2 / 10000).toFixed(3)} m²</td><td>cut ${p.cutQty}${p.mirror ? " (mirrored)" : ""}</td></tr>`).join("");
  const totalArea = pieces.reduce((sum, p) => sum + (p.areaCm2 || 0), 0);
  return `<!doctype html><html><head><meta charset="utf-8"><title>${setName}</title>
<style>@page{size:A4;margin:14mm}body{font-family:sans-serif;margin:24px}h1{font-size:20px}table{border-collapse:collapse;width:100%;font-size:13px}td,th{border:1px solid #999;padding:6px 8px;text-align:left}</style></head><body>
<h1>${setName}</h1><p>${pieces.length} pieces · ${(totalArea / 10000).toFixed(2)} m² total pattern area · exported ${new Date().toLocaleString()}</p>
<table><tr><th>Code</th><th>Name</th><th>Section</th><th>Size</th><th>Area</th><th>Cutting</th></tr>${rows}</table>
<p style="margin-top:16px;font-size:12px;color:#555">Companion SVG files are true size: 1 SVG unit = 1 cm. Print or plot at 100%.</p>
</body></html>`;
}

/* ================= AI (multi-provider via /api/ai) ================= */


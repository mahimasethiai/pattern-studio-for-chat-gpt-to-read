import { C, FONT } from "./theme.js";
import { Btn, Field, inputStyle } from "./ui.jsx";
import { downloadBlob } from "./exports.js";
import { bbox } from "./geometry.js";

/* ============================================================
   Reports — every printable/exportable document builder (HTML
   handouts, CSV, coloured Excel) plus the Reports panel UI.
   Pure functions + one presentational component; no app state
   of its own beyond the two report pickers.
   ============================================================ */

export function buildSwatchSheetHTML(entries, schema) {
  const cards = entries.map(e => {
    const weftHtml = (e.weft || []).map(w => `<span class="sw" style="background:${w.color}" title="${w.type}"></span>`).join("");
    return `<div class="card">
      <div class="hd">${e.setNo ? `<span class="set">Set ${e.setNo}</span>` : ""} ${e.name || ""}</div>
      <div class="meta">${(e.garmentTypes || []).join(", ")}${e.patternNo ? " · #" + e.patternNo : ""}${e.vendor ? " · " + e.vendor : ""}</div>
      <div class="row"><span class="lbl">Warp</span><span class="sw" style="background:${e.warp?.color || "#eee"}"></span><span class="tt">${e.warp?.type || ""}</span></div>
      <div class="row"><span class="lbl">Weft</span>${weftHtml || '<span class="tt">—</span>'}</div>
    </div>`;
  }).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>Colour sheet</title>
<style>
  @page{size:A4;margin:10mm} body{font-family:sans-serif;margin:0}
  .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
  .card{border:1px solid #ccc;border-radius:6px;padding:10px;break-inside:avoid}
  .hd{font-weight:700;font-size:13px} .set{color:#3D5AC8;font-family:monospace;margin-right:4px}
  .meta{font-size:11px;color:#666;margin:2px 0 6px}
  .row{display:flex;align-items:center;gap:4px;margin-top:3px}
  .lbl{font-size:10px;color:#999;width:34px}
  .sw{width:16px;height:16px;border-radius:3px;border:1px solid #bbb;display:inline-block}
  .tt{font-size:11px;color:#444;margin-left:2px}
</style></head><body><div class="grid">${cards}</div>
<script>window.onload=()=>setTimeout(()=>window.print(),300)</script></body></html>`;
}

/* ---------- report builders ---------- */

export function silhouetteSvgStr(p, size) {
  if (!p.outlineCm || p.outlineCm.length < 3) return "";
  const b = bbox(p.outlineCm);
  const w = (b.maxX - b.minX) || 1, h = (b.maxY - b.minY) || 1, pad = Math.max(w, h) * 0.1;
  return `<svg width="${size}" height="${size}" viewBox="${(b.minX - pad).toFixed(1)} ${(b.minY - pad).toFixed(1)} ${(w + 2 * pad).toFixed(1)} ${(h + 2 * pad).toFixed(1)}" preserveAspectRatio="xMidYMid meet"><polygon points="${p.outlineCm.map(q => q.join(",")).join(" ")}" fill="none" stroke="#23221C" stroke-width="${(Math.max(w, h) / 45).toFixed(2)}"/></svg>`;
}

export function wovenChipStr(warp, weft) {
  const ground = warp?.color || "#E4DCC8";
  const wefts = (weft || []).filter(w => w.color);
  const n = Math.max(wefts.length, 1);
  let stripes = "";
  wefts.forEach((w, i) => {
    for (let r = 0; r < 3; r++) {
      stripes += `<rect x="0" y="${(1.5 + ((r * n + i) * 21) / (n * 3)).toFixed(1)}" width="46" height="${Math.max(1.5, 6 / n).toFixed(1)}" fill="${w.color}" opacity="0.92"/>`;
    }
  });
  return `<svg width="46" height="24" style="border-radius:4px;border:1px solid #ccc"><rect width="46" height="24" fill="${ground}"/>${stripes}</svg>`;
}

export function garmentCardHTML(e, pieces) {
  const weftList = (e.weft || []).map(w => `<span class="sw" style="background:${w.color}"></span>${w.type || ""}`).join(" &nbsp; ");
  const sil = pieces.slice(0, 8).map(p => silhouetteSvgStr(p, 38)).join("");
  return `<div class="card">
    <div class="hd">${e.patternNo ? `<span class="no">#${e.patternNo}</span>` : ""} ${e.name || "unnamed"} ${e.setNo ? `<span class="set">set ${e.setNo}</span>` : ""}</div>
    <div class="meta">${(e.garmentTypes || []).join(", ")}${e.status ? " · " + e.status : ""}</div>
    <div class="row"><span class="lbl">Cloth</span>${wovenChipStr(e.warp, e.weft)}</div>
    <div class="row"><span class="lbl">Warp</span><span class="sw" style="background:${e.warp?.color || "#eee"}"></span>${e.warp?.type || "—"}</div>
    <div class="row"><span class="lbl">Weft</span>${weftList || "—"}</div>
    ${pieces.length ? `<div class="row"><span class="lbl">Patterns</span><span class="sil">${sil}</span> <span class="cnt">${pieces.length} piece${pieces.length !== 1 ? "s" : ""}</span></div>` : ""}
    ${e.notes ? `<div class="notes">${e.notes}</div>` : ""}
  </div>`;
}

export const REPORT_CSS = `
  @page{size:A4;margin:10mm} body{font-family:sans-serif;margin:0;color:#23221C}
  h1{font-size:18px;margin:0 0 2px} .sub{font-size:11px;color:#666;margin-bottom:12px}
  .grid{display:grid;grid-template-columns:repeat(2,1fr);gap:8px}
  .card{border:1px solid #ccc;border-radius:6px;padding:10px;break-inside:avoid}
  .hd{font-weight:700;font-size:13px} .no{color:#3D5AC8;font-family:monospace;margin-right:2px}
  .set{color:#999;font-family:monospace;font-size:11px;font-weight:400;margin-left:4px}
  .meta{font-size:11px;color:#666;margin:2px 0 6px}
  .row{display:flex;align-items:center;gap:5px;margin-top:4px;font-size:11px;flex-wrap:wrap}
  .lbl{font-size:9px;color:#999;width:42px;text-transform:uppercase;letter-spacing:0.05em;flex-shrink:0}
  .sw{width:14px;height:14px;border-radius:3px;border:1px solid #bbb;display:inline-block;vertical-align:middle}
  .sil svg{margin-right:2px} .cnt{color:#3D5AC8;font-family:monospace;font-size:10px}
  .notes{font-size:10px;color:#555;margin-top:6px;border-top:1px dashed #ddd;padding-top:4px}
  /* Shared table rules. Fixed layout means a long value clips rather than
     widening its column, so cells must be allowed to wrap — otherwise
     aligning the columns would just trade one truncation problem for
     another. */
  table{border-collapse:collapse;width:100%;font-size:11px}
  th{background:#23221C;color:#fff;padding:5px 8px;text-align:left;font-size:11px;font-weight:600}
  td{border-bottom:1px solid #e2e2dc;padding:5px 8px;vertical-align:top;overflow-wrap:anywhere;word-break:break-word}
  /* Repeat the header on every printed sheet — a multi-page table with the
     headings only on page 1 is unreadable by page 3. */
  thead{display:table-header-group} tr{break-inside:avoid}
  tr.grouphead td{background:#F2EFE6;font-weight:700;font-size:12px;padding:7px 8px;border-top:1px solid #ccc}
`;

export function buildWorkOrderHTML(vendor, meta, rows, piecesFor) {
  const cards = rows.map(e => garmentCardHTML(e, piecesFor(e))).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>Work order — ${vendor}</title><style>${REPORT_CSS}</style></head><body>
    <h1>Work order — ${vendor}</h1>
    <div class="sub">${[meta?.contact, meta?.notes].filter(Boolean).join(" · ")}${meta?.contact || meta?.notes ? " · " : ""}${rows.length} garment${rows.length !== 1 ? "s" : ""} · ${new Date().toLocaleDateString()}</div>
    <div class="grid">${cards}</div>
    <script>window.onload=()=>setTimeout(()=>window.print(),300)</script></body></html>`;
}

export function buildRecipeHTML(setNo, rows, piecesFor) {
  const cards = rows.map(e => garmentCardHTML(e, piecesFor(e))).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>Set ${setNo} — recipe</title><style>${REPORT_CSS}</style></head><body>
    <h1>Set ${setNo} — recipe sheet</h1>
    <div class="sub">Everything needed to make this set again · ${rows.length} garment${rows.length !== 1 ? "s" : ""} · ${new Date().toLocaleDateString()}</div>
    <div class="grid">${cards}</div>
    <script>window.onload=()=>setTimeout(()=>window.print(),300)</script></body></html>`;
}

// One-page production sheet for a SINGLE garment — the document you pin up
// or hand over: cloth story with hex codes, order/segment, exact marker
// metres, linked patterns with dimensions, motifs and designs.

export function buildTechPackHTML(e, pieces, ord, seg, motifs, designs, weaveExchange) {
  const sil = pieces.map(p => `<div class="pc">${silhouetteSvgStr(p, 64)}<div class="pcm">${p.code || ""} ${p.name || ""}<br/>${p.widthCm ?? "?"}×${p.heightCm ?? "?"} cm · cut ${p.cutQty || 1}${p.mirror ? " (m)" : ""}</div></div>`).join("");
  const weftList = (e.weft || []).map(w => `<span class="sw" style="background:${w.color}"></span> ${w.type || ""} <span class="hex">${w.color || ""}</span>`).join(" &nbsp; ");
  // Weave Studio import, when linked: the REAL rendered cloth (not the
  // warp/weft-stripe simulation), finished physical size, and the actual
  // yarn palette used — genuinely more accurate for a production handoff.
  const weaveSection = weaveExchange ? `
  <div class="row" style="margin-top:10px"><span class="lbl">Weave Studio</span>
    <img src="${weaveExchange.swatch}" style="width:120px;height:90px;object-fit:cover;border:1px solid #ccc;border-radius:4px;vertical-align:middle;margin-right:8px"/>
    <span style="font-size:11px;color:#555">${weaveExchange.source?.designName || weaveExchange.fabric?.name || ""} · finished ${weaveExchange.fabric?.finishedWidthCm ?? "?"}×${weaveExchange.fabric?.finishedLengthCm ?? "?"} cm</span>
  </div>
  <div class="row"><span class="lbl">Yarns</span>${(weaveExchange.yarns || []).map(y => `<span class="sw" style="background:${y.color}"></span> ${y.name || ""}${y.material ? " (" + y.material + ")" : ""}`).join(" &nbsp; ") || "—"}</div>` : "";
  return `<!doctype html><html><head><meta charset="utf-8"><title>Tech pack #${e.serial}</title><style>${REPORT_CSS}
  .pcs{display:flex;flex-wrap:wrap;gap:12px;margin-top:8px} .pc{text-align:center} .pcm{font-size:9px;color:#555;margin-top:2px} .hex{font-family:monospace;font-size:9px;color:#888}
  table{border-collapse:collapse;margin-top:12px;width:100%} .big td{font-size:12px;padding:6px 9px;border:1px solid #ddd} .big td:first-child{width:110px;color:#999;font-size:10px;text-transform:uppercase;letter-spacing:0.05em}
  </style></head><body>
  <h1>#${e.serial} ${e.name || "unnamed"}${e.setNo ? ` · set ${e.setNo}` : ""}</h1>
  <div class="sub">${(e.garmentTypes || []).join(", ")}${e.status ? " · " + e.status : ""}${e.vendor ? " · " + e.vendor : ""} · ${new Date().toLocaleDateString()}</div>
  <div class="row"><span class="lbl">Cloth</span>${wovenChipStr(e.warp, e.weft)}</div>
  <div class="row"><span class="lbl">Warp</span><span class="sw" style="background:${e.warp?.color || "#eee"}"></span> ${e.warp?.type || "—"} <span class="hex">${e.warp?.color || ""}</span></div>
  <div class="row"><span class="lbl">Weft</span>${weftList || "—"}</div>
  ${weaveSection}
  <table class="big">
  <tr><td>Fabric order</td><td>${ord ? `ORD-${ord.serial} · ${ord.vendor || ""} · ${ord.widthCm || "?"} cm wide${seg ? ` · segment ${seg.name} (${seg.fromM}–${seg.toM} m)` : ""}` : "—"}</td></tr>
  <tr><td>Marker</td><td>${e.markerLenCm > 0 ? `${(e.markerLenCm / 100).toFixed(2)} m used${e.markerEfficiency ? ` · ${e.markerEfficiency}% efficiency` : ""}` : "not nested yet"}</td></tr>
  <tr><td>Motifs</td><td>${(motifs || []).map(m => m.name).join(", ") || "—"}</td></tr>
  <tr><td>Designs</td><td>${(designs || []).map(d => d.name || d.id).join(", ") || "—"}</td></tr>
  ${e.notes ? `<tr><td>Notes</td><td>${e.notes}</td></tr>` : ""}
  </table>
  ${pieces.length ? `<div class="pcs">${sil}</div>` : ""}
  <script>window.onload=()=>setTimeout(()=>window.print(),300)</script></body></html>`;
}

// A genuine spreadsheet, not just CSV: warp/weft render as COLOURED cells
// (impossible in CSV), one row per garment. Saved as .xls — Excel opens HTML
// tables natively under that extension; for Google Sheets, upload to Drive
// and "Open with Google Sheets" converts it automatically.

export function buildExcelHTML(entries, schema, orders) {
  const customKeys = schema.fields.filter(f => !f.core).map(f => ({ key: f.key, label: f.label }));
  const heads = ["S.No", "Name", "Garment types", "Set No.", "Vendor", "Stage", "Warp type", "Warp colour", "Weft", "Fabric order", "Marker m", "Notes", ...customKeys.map(c => c.label)];
  const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const th = heads.map(h => `<th style="background:#23221C;color:#fff;padding:6px 10px;font-family:sans-serif;font-size:12px;text-align:left;white-space:nowrap">${esc(h)}</th>`).join("");
  const rows = entries.map(e => {
    const ord = orders.find(o => o.id === e.fabricOrderId);
    const weft = (e.weft || []).map(w => `<span style="display:inline-block;width:11px;height:11px;background:${w.color || "#eee"};border:1px solid #999;margin-right:3px"></span>${esc(w.type || "")}`).join(" ");
    const tds = [
      e.serial ?? "", e.name || "", (e.garmentTypes || []).join(", "), e.setNo || "", e.vendor || "", e.status || "",
      e.warp?.type || "", `<span style="display:inline-block;width:16px;height:16px;background:${e.warp?.color || "#eee"};border:1px solid #999"></span> ${esc(e.warp?.color || "")}`,
      weft, ord ? `ORD-${ord.serial}` : "", e.markerLenCm > 0 ? (e.markerLenCm / 100).toFixed(2) : "", esc(e.notes || ""),
      ...customKeys.map(c => esc((e.custom || {})[c.key] ?? "")),
    ];
    return `<tr>${tds.map((v, i) => `<td style="padding:5px 10px;font-family:sans-serif;font-size:12px;border-bottom:1px solid #ddd;${i === 1 ? "font-weight:600" : ""}">${v}</td>`).join("")}</tr>`;
  }).join("");
  return `<html><head><meta charset="utf-8"></head><body><table>${`<tr>${th}</tr>`}${rows}</table></body></html>`;
}

// One-page printable LIST of exactly what's currently shown — search, stage,
// type, vendor filters and all. "Every garment in Pattern stage" is: filter
// to that stage on the Garments tab, then press Print list.

export function buildListPrintHTML(entries, title, filterDesc) {
  const rows = entries.map(e => `<tr>
    <td>${e.serial ?? ""}</td><td>${e.name || "unnamed"}</td><td>${(e.garmentTypes || []).join(", ")}</td>
    <td>${e.vendor || ""}</td><td>${e.status || ""}</td><td>${e.setNo || ""}</td>
  </tr>`).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title><style>${REPORT_CSS}
  table{border-collapse:collapse;width:100%;margin-top:10px} td,th{border:1px solid #ccc;padding:6px 9px;font-size:12px;text-align:left} th{background:#f4f4f0}
  </style></head><body>
  <h1>${title}</h1>
  <div class="sub">${filterDesc ? filterDesc + " · " : ""}${entries.length} garment${entries.length !== 1 ? "s" : ""} · ${new Date().toLocaleDateString()}</div>
  <table><tr><th>S.No</th><th>Name</th><th>Type</th><th>Vendor</th><th>Stage</th><th>Set</th></tr>${rows}</table>
  <script>window.onload=()=>setTimeout(()=>window.print(),300)</script></body></html>`;
}

// Printable board handout: same grouping as the on-screen board, columns
// exactly matching the "On cards" selection at the moment of printing.
// Visual board print — renders the board AS SEEN (columns of cards side by
// side), not converted to a data table, scaled to fit exactly one A4 sheet.
// Same fixed-physical-size SVG convention as every other print sheet in this
// app (19x27.7cm printable area inside a 10mm page margin) — that's what
// guarantees "fits on one page" reliably, rather than hoping CSS print
// pagination behaves. Deliberately best-effort at high column/card counts:
// text shrinks to fit rather than the sheet ever exceeding one page, since
// that's what was actually asked for.
export function buildBoardVisualPrintHTML(groupLabel, groups, show, ctx, opts) {
  // Local — the identically named helper further up lives in a different
  // function and is not in scope here. Names with & or < would otherwise
  // produce malformed SVG and silently drop the rest of the card.
  const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const orientation = (opts && opts.orientation) || "portrait";
  const fitMode = (opts && opts.fitMode) || "multipage";
  const PAGE_W = orientation === "landscape" ? 27.7 : 19;
  const PAGE_H = orientation === "landscape" ? 19 : 27.7;
  const HEAD = 0.9, colGap = 0.15, cardGap = 0.1;

  const showLabelFor = (k) => {
    if (k === "cloth") return null;
    if (k === "status") return e => e.status || "";
    if (k === "setNo") return e => e.setNo ? "set " + e.setNo : "";
    if (k === "pats") return e => { const n = ctx.piecesFor(e).length; return n ? n + " pat" : ""; };
    if (k === "marker") return e => e.markerLenCm > 0 ? "✂" + (e.markerLenCm / 100).toFixed(1) + "m" : "";
    const f = ctx.schema.fields.find(x => x.key === k);
    if (!f) return null;
    return e => {
      const raw = f.core ? e[f.key] : (e.custom || {})[f.key];
      if (f.type === "multiselect") return (raw || []).join(", ");
      return raw ? String(raw) : "";
    };
  };
  const lineGetters = show.filter(k => k !== "cloth").map(showLabelFor).filter(Boolean);

  const wovenSwatch = (x, y, w, h, warp, weft) => {
    const ground = warp?.color || "#E4DCC8";
    const wefts = (weft || []).filter(w2 => w2.color).slice(0, 4);
    const n = Math.max(wefts.length, 1);
    let s = `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${ground}" stroke="#999" stroke-width="0.01"/>`;
    wefts.forEach((w2, i) => {
      s += `<rect x="${x}" y="${(y + h * (i + 0.5) / n - h / (n * 6)).toFixed(3)}" width="${w}" height="${(h / (n * 3)).toFixed(3)}" fill="${w2.color}" opacity="0.9"/>`;
    });
    return s;
  };

  // Lay out one page: an array of {label, entries} columns already sliced to
  // what belongs on THIS page, at a given column width and card height.
  const renderPage = (cols, colW, cardH, pageNum, totalPages) => {
    const fs = Math.max(0.16, Math.min(0.34, cardH * 0.22));
    const swH = Math.min(cardH * 0.32, 0.55);
    let body = "";
    cols.forEach((col, ci) => {
      if (!col.entries.length && totalPages > 1) return; // skip an empty continuation column rather than a bare floating label
      const cx = ci * (colW + colGap);
      body += `<text x="${cx}" y="${HEAD - 0.15}" font-size="0.3" font-family="sans-serif" font-weight="bold">${col.label}</text>
      <text x="${cx}" y="${HEAD - 0.15}" font-size="0.24" font-family="sans-serif" text-anchor="end" fill="#888">${col.entries.length}</text>`;
      col.entries.forEach((e, ei) => {
        const cy = HEAD + ei * (cardH + cardGap);
        // Literal hex, NOT a theme token. This string becomes a standalone
        // HTML file with no app stylesheet, so a CSS variable resolves to
        // nothing and the browser falls back to an initial value — which is
        // how these cards came out dark. Print output must never reference
        // C.* for the same reason, and must stay light regardless of the
        // theme on screen: nobody wants a dark-mode printout.
        let card = `<rect x="${cx}" y="${cy}" width="${colW}" height="${cardH}" fill="#FCFBF7" stroke="#ccc" stroke-width="0.012" rx="0.05"/>`;
        card += `<text x="${(cx + 0.08).toFixed(3)}" y="${(cy + fs + 0.05).toFixed(3)}" font-size="${fs}" font-family="monospace" fill="#3D5AC8">#${e.serial ?? ""}</text>`;
        // Character budgets computed from the actual glyph width at this font
        // size, not a magic chars-per-inch multiplier. The old `colW * 4`
        // allowed about 6 characters in a 1.5in column, so nearly every
        // garment name was cut to a stub.
        const fitChars = (widthIn, sizeIn, mono) => Math.max(3, Math.floor(widthIn / (sizeIn * (mono ? 0.62 : 0.5))));
        const nameW = colW - 0.16 - fs * 1.6;
        card += `<text x="${(cx + 0.08 + fs * 1.6).toFixed(3)}" y="${(cy + fs + 0.05).toFixed(3)}" font-size="${fs}" font-family="sans-serif" font-weight="bold">${esc((e.name || "unnamed").slice(0, fitChars(nameW, fs, false)))}</text>`;
        let ly = cy + fs + 0.14;
        if (show.includes("cloth") && cardH - (ly - cy) > swH + 0.1) {
          card += wovenSwatch(cx + 0.08, ly, colW - 0.16, swH, e.warp, e.weft);
          ly += swH + 0.06;
        }
        // One field per line while there's vertical room, instead of joining
        // everything with " · " into a single line and slicing it — that
        // dropped every field after the first as soon as the text ran past
        // the column, which is why chosen card fields went missing in print.
        const lineFs = fs * 0.85;
        const perLine = fitChars(colW - 0.16, lineFs, true);
        for (const g2 of lineGetters) {
          const txt = g2(e);
          if (!txt) continue;
          if (ly + lineFs > cy + cardH - 0.02) break; // no room left on this card
          card += `<text x="${(cx + 0.08).toFixed(3)}" y="${(ly + lineFs).toFixed(3)}" font-size="${lineFs.toFixed(3)}" font-family="monospace" fill="#666">${esc(String(txt).slice(0, perLine))}</text>`;
          ly += lineFs * 1.25;
        }
        body += card;
      });
    });
    const footer = totalPages > 1 ? `<text x="${PAGE_W - 1.5}" y="${PAGE_H - 0.3}" font-size="0.24" font-family="monospace" fill="#999">page ${pageNum} of ${totalPages}</text>` : "";
    return `<div style="page-break-after:always">
      <svg width="${PAGE_W}cm" height="${PAGE_H}cm" viewBox="0 0 ${PAGE_W} ${PAGE_H}">
        ${pageNum === 1 ? `<text x="0" y="0.6" font-size="0.4" font-family="sans-serif" font-weight="bold">Board — grouped by ${groupLabel}</text>
        <text x="0" y="1.0" font-size="0.24" font-family="sans-serif" fill="#888">${new Date().toLocaleDateString()}${totalPages > 1 ? ` · ${totalPages} page${totalPages !== 1 ? "s" : ""}` : ""}</text>` : ""}
        ${body}${footer}
      </svg>
    </div>`;
  };

  let pageBlocks = [];
  if (fitMode === "onepage") {
    const nCols = Math.max(1, groups.length);
    const colW = (PAGE_W - colGap * (nCols - 1)) / nCols;
    let maxCards = 1;
    for (const g of groups) if (g.entries.length > maxCards) maxCards = g.entries.length;
    const bodyH = PAGE_H - HEAD;
    // Genuinely never drops a card — the floor is small, not zero, so at
    // very high density text shrinks a lot rather than content disappearing.
    const cardH = Math.max(0.22, (bodyH - cardGap * (maxCards - 1)) / maxCards);
    pageBlocks = [renderPage(groups, colW, cardH, 1, 1)];
  } else {
    const MIN_COL_W = 3.0, MIN_CARD_H = 0.9;
    const colsPerPage = Math.max(1, Math.floor((PAGE_W + colGap) / (MIN_COL_W + colGap)));
    const bodyH = PAGE_H - HEAD;
    const rowsPerPage = Math.max(1, Math.floor((bodyH + cardGap) / (MIN_CARD_H + cardGap)));
    const numColBands = Math.max(1, Math.ceil(groups.length / colsPerPage));
    const rawPages = [];
    for (let cb = 0; cb < numColBands; cb++) {
      const bandGroups = groups.slice(cb * colsPerPage, (cb + 1) * colsPerPage);
      if (!bandGroups.length) continue;
      const colW = Math.max(MIN_COL_W, (PAGE_W - colGap * (bandGroups.length - 1)) / bandGroups.length);
      let bandMax = 1;
      for (const g of bandGroups) if (g.entries.length > bandMax) bandMax = g.entries.length;
      const numRowBands = Math.max(1, Math.ceil(bandMax / rowsPerPage));
      for (let rb = 0; rb < numRowBands; rb++) {
        const cols = bandGroups.map(g => ({ label: g.label, entries: g.entries.slice(rb * rowsPerPage, (rb + 1) * rowsPerPage) }));
        rawPages.push({ cols, colW });
      }
    }
    const total = Math.max(1, rawPages.length);
    pageBlocks = rawPages.map((p, i) => renderPage(p.cols, p.colW, MIN_CARD_H, i + 1, total));
    if (!pageBlocks.length) pageBlocks = [renderPage([], PAGE_W, 1, 1, 1)];
  }

  return `<!doctype html><html><head><meta charset="utf-8"><title>Board — ${groupLabel}</title>
<style>@page{size:A4 ${orientation};margin:10mm} body{margin:0} svg{display:block}</style></head><body>
${pageBlocks.join("\n")}
<script>window.onload=()=>setTimeout(()=>window.print(),300)</script></body></html>`;
}
export function buildBoardPrintHTML(groupLabel, groups, show, ctx) {
  const colDefs = [
    { label: "S.No", get: e => e.serial ?? "" },
    { label: "Name", get: e => e.name || "unnamed" },
  ];
  if (show.includes("cloth")) colDefs.push({ label: "Cloth", get: e => wovenChipStr(e.warp, e.weft) });
  if (show.includes("status")) colDefs.push({ label: "Stage", get: e => e.status || "" });
  if (show.includes("setNo")) colDefs.push({ label: "Set", get: e => e.setNo || "" });
  if (show.includes("pats")) colDefs.push({ label: "Patterns", get: e => { const n = ctx.piecesFor(e).length; return n ? String(n) : ""; } });
  if (show.includes("marker")) colDefs.push({ label: "Marker", get: e => e.markerLenCm > 0 ? (e.markerLenCm / 100).toFixed(2) + " m" : "" });
  for (const k of show) {
    if (["cloth", "status", "setNo", "pats", "marker"].includes(k)) continue;
    const f = ctx.schema.fields.find(x => x.key === k);
    if (!f) continue;
    colDefs.push({
      label: f.label, get: e => {
        const raw = f.core ? e[f.key] : (e.custom || {})[f.key];
        if (f.type === "multiselect") return (raw || []).join(", ");
        if (f.type === "order") { const o = ctx.orders.find(x => x.id === e.fabricOrderId); return o ? "ORD-" + o.serial : ""; }
        if (f.type === "dates") return e.followUpDate ? "f-up " + e.followUpDate : (e.orderDate || "");
        if (f.type === "color") return raw ? `<span class="sw" style="background:${raw}"></span>` : "";
        return raw ?? "";
      }
    });
  }
  // ONE table, with each group announced by a full-width header row —
  // previously every group built its own <table>, and a table sizes its
  // columns from its own content alone, so "Vendor" landed in a different
  // place in every section and nothing lined up down the page. A single
  // table with fixed layout gives one set of column widths for the whole
  // document. Widths are shared evenly, with the first column (S.No) kept
  // narrow since it never needs the space.
  const nCols = colDefs.length;
  const colgroup = `<colgroup>${colDefs.map((c, i) =>
    `<col style="width:${i === 0 ? 6 : (94 / Math.max(1, nCols - 1)).toFixed(2)}%">`).join("")}</colgroup>`;
  const sections = `<table style="table-layout:fixed;width:100%">
  ${colgroup}
  <thead><tr>${colDefs.map(c => `<th>${c.label}</th>`).join("")}</tr></thead>
  <tbody>${groups.map(g => `<tr class="grouphead"><td colspan="${nCols}">${g.label} · ${g.entries.length}</td></tr>
  ${g.entries.map(e => `<tr>${colDefs.map(c => `<td>${c.get(e)}</td>`).join("")}</tr>`).join("")}`).join("")}</tbody></table>`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>Board — ${groupLabel}</title><style>${REPORT_CSS}
  table{border-collapse:collapse;width:100%} td,th{border:1px solid #ccc;padding:5px 8px;font-size:11px;text-align:left} th{background:#f4f4f0}
  </style></head><body><h1>Board — grouped by ${groupLabel}</h1><div class="sub">${new Date().toLocaleDateString()}</div>${sections}
  <script>window.onload=()=>setTimeout(()=>window.print(),300)</script></body></html>`;
}

export function entriesToCSV(entries, schema) {
  const customKeys = schema.fields.filter(f => !f.core).map(f => ({ key: f.key, label: f.label }));
  const heads = ["Name", "Garment types", "Garment No.", "Set No.", "Vendor", "Warp type", "Warp colour", "Weft (type:colour)", "Linked group", "Stage", "Order date", "Follow-up", "Notes", ...customKeys.map(c => c.label)];
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = [heads.map(esc).join(",")];
  for (const e of entries) {
    lines.push([
      e.name, (e.garmentTypes || []).join("; "), e.patternNo, e.setNo, e.vendor,
      e.warp?.type || "", e.warp?.color || "",
      (e.weft || []).map(w => `${w.type || ""}:${w.color || ""}`).join(" | "),
      e.linkedGroup, e.status, e.orderDate || "", e.followUpDate || "", e.notes,
      ...customKeys.map(c => (e.custom || {})[c.key] ?? ""),
    ].map(esc).join(","));
  }
  return lines.join("\n");
}

/* ---------- Phase D: motif read-back from the shared Drive folder ---------- */

// Motif Studio is built separately, so its snapshot's exact key names may
// drift — this reader is deliberately tolerant: it accepts any array under a
// key containing "motif" whose items look like {id, name|title}, and reads
// garment links from any of several plausible property names. Once Motif
// Studio's schema is final, tighten this to the agreed contract:
// each motif carries garmentIds: [<Pattern Studio db-entry ids>].

// The Reports panel — vendor work orders, set recipe sheets, and the
// whole-database CSV / Excel exports. Visibility (showReports) is owned by
// whoever mounts this, same as before the split.
export function ReportsPanel({ schema, entries, orders, vendorMeta, piecesFor, setNos, reportVendor, setReportVendor, reportSet, setReportSet, setToast }) {
  return (
    <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 14, padding: 20 }} className="grid gap-4">
          <div style={{ fontFamily: FONT, fontWeight: 700, fontSize: 15, color: C.ink }}>Reports &amp; handouts</div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="grid gap-2">
              <Field label="Vendor work order — their garments, colours, patterns">
                <select value={reportVendor} onChange={e => setReportVendor(e.target.value)} style={inputStyle}>
                  <option value="">choose vendor…</option>
                  {schema.vendors.map(v => <option key={v} value={v}>{v} ({entries.filter(e => e.vendor === v).length})</option>)}
                </select>
              </Field>
              <Btn kind="blue" small disabled={!reportVendor} onClick={() => {
                downloadBlob(`work-order-${reportVendor}.html`, "text/html", buildWorkOrderHTML(reportVendor, vendorMeta[reportVendor], entries.filter(e => e.vendor === reportVendor), piecesFor));
                setToast("Work order downloaded.");
              }}>📄 Work order</Btn>
            </div>
            <div className="grid gap-2">
              <Field label="Set recipe sheet — how to make this set again">
                <select value={reportSet} onChange={e => setReportSet(e.target.value)} style={inputStyle}>
                  <option value="">choose set…</option>
                  {setNos.map(sn => <option key={sn} value={sn}>Set {sn} ({entries.filter(e => e.setNo === sn).length})</option>)}
                </select>
              </Field>
              <Btn kind="blue" small disabled={!reportSet} onClick={() => {
                downloadBlob(`set-${reportSet}-recipe.html`, "text/html", buildRecipeHTML(reportSet, entries.filter(e => e.setNo === reportSet), piecesFor));
                setToast("Recipe sheet downloaded.");
              }}>📄 Recipe sheet</Btn>
            </div>
            <div className="grid gap-2">
              <Field label="Everything as a spreadsheet — never trapped in the app">
                <div style={{ fontFamily: FONT, fontSize: 12, color: C.inkSoft, paddingTop: 6 }}>All rows, all fields, including custom ones. Opens in Excel / Sheets.</div>
              </Field>
              <div className="flex gap-2 flex-wrap">
                <Btn kind="blue" small disabled={!entries.length} onClick={() => {
                  downloadBlob("garment-database.csv", "text/csv", entriesToCSV(entries, schema));
                  setToast("CSV downloaded — plain text, opens anywhere.");
                }}>⬇ CSV</Btn>
                <Btn kind="blue" small disabled={!entries.length} onClick={() => {
                  downloadBlob("garment-database.xls", "application/vnd.ms-excel", buildExcelHTML(entries, schema, orders));
                  setToast("Excel file downloaded — opens in Excel directly, or upload to Drive and \u201cOpen with Google Sheets\u201d to convert.");
                }}>⬇ Excel (colours)</Btn>
              </div>
            </div>
          </div>
        </div>
  );
}

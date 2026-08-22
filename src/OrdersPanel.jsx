import { C, FONT, MONO, hexToRgba } from "./theme.js";
import { Btn, inputStyle } from "./ui.jsx";
import { downloadBlob } from "./exports.js";
import { STATUS_COLORS, ORDER_STAGES, Swatch } from "./dbShared.jsx";
import { REPORT_CSS } from "./Reports.jsx";

/* ============================================================
   OrdersPanel — fabric orders (weave runs): segments, weft
   colours, estimated-vs-exact metres, the vendor-facing weave
   sheet. Split out of Database.jsx unchanged.
   ============================================================ */

export function buildWeaveOrderHTML(o) {
  const segRows = (o.segments || []).map(sg => {
    const len = Math.max(0, (parseFloat(sg.toM) || 0) - (parseFloat(sg.fromM) || 0));
    const wefts = (sg.weft || []).map(w => `<span class="sw" style="background:${w.color}"></span> ${w.type || ""}`).join(" &nbsp; ");
    return `<tr><td>${sg.name}</td><td>${sg.fromM}–${sg.toM} m</td><td>${len.toFixed(1)} m</td><td>${wefts || "—"}</td></tr>`;
  }).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>Weave order ORD-${o.serial}</title><style>${REPORT_CSS}
  table{border-collapse:collapse;width:100%;margin-top:10px} td,th{border:1px solid #ccc;padding:7px 9px;font-size:12px;text-align:left} th{background:#f4f4f0}
  </style></head><body>
  <h1>Weave order — ORD-${o.serial}${o.name ? " · " + o.name : ""}</h1>
  <div class="sub">${o.vendor || ""} · ${new Date().toLocaleDateString()}${o.orderDate ? " · ordered " + o.orderDate : ""}</div>
  <div class="row"><span class="lbl">Warp</span><span class="sw" style="background:${o.warp?.color || "#eee"}"></span> ${o.warp?.type || "—"}</div>
  <div class="row"><span class="lbl">Width</span>${o.widthCm || "?"} cm</div>
  <div class="row"><span class="lbl">Total</span>${o.totalM || "?"} m</div>
  <table><tr><th>Segment</th><th>Metres</th><th>Length</th><th>Weft</th></tr>${segRows}</table>
  <div class="notes">Weft changes exactly at the metre marks above.${o.notes ? " " + o.notes : ""}</div>
  <script>window.onload=()=>setTimeout(()=>window.print(),300)</script></body></html>`;
}

/* ---------- Fabric orders view: one card per weave run ---------- */

export function OrdersPanel({ orders, saveOrders, entries, saveEntries, vendors, piecesFor, setToast }) {
  const upd = (id, patch) => saveOrders(orders.map(o => o.id === id ? { ...o, ...patch } : o));
  const updSeg = (oid, sid, patch) => saveOrders(orders.map(o => o.id !== oid ? o : { ...o, segments: (o.segments || []).map(sg => sg.id === sid ? { ...sg, ...patch } : sg) }));

  const onLoomM = orders.filter(o => o.status !== "Received").reduce((s2, o) => s2 + (parseFloat(o.totalM) || 0), 0);
  const linkedCount = entries.filter(e => e.fabricOrderId).length;

  const pushColours = (o) => {
    let n = 0;
    const next = entries.map(en => {
      if (en.fabricOrderId !== o.id) return en;
      const sg = (o.segments || []).find(x => x.id === en.segmentId);
      n++;
      return { ...en, vendor: o.vendor || en.vendor, warp: o.warp ? { ...o.warp } : en.warp, ...(sg && sg.weft?.length ? { weft: sg.weft.map(w => ({ ...w })) } : {}) };
    });
    saveEntries(next);
    setToast(n ? `Colours pushed to ${n} linked garment${n !== 1 ? "s" : ""}.` : "No garments linked to this order yet.");
  };

  return (
    <div className="grid gap-4">
      <div style={{ fontFamily: MONO, fontSize: 12, color: C.inkSoft }}>
        {orders.length} order{orders.length !== 1 ? "s" : ""} · {onLoomM} m on the loom (not yet received) · {linkedCount} garment{linkedCount !== 1 ? "s" : ""} linked ·
        one warp per order (that's the loom); wefts change per segment.
      </div>

      {orders.length === 0 && (
        <div style={{ border: `2px dashed ${C.border}`, borderRadius: 14, padding: 40, textAlign: "center", background: C.panel, fontFamily: FONT, fontSize: 14, color: C.inkSoft }}>
          No fabric orders yet — press <b>+ New order</b> above to plan your first weave run.
        </div>
      )}

      {orders.map(o => {
        const segs = o.segments || [];
        const total = parseFloat(o.totalM) || 0;
        const allocated = segs.reduce((s2, sg) => s2 + Math.max(0, (parseFloat(sg.toM) || 0) - (parseFloat(sg.fromM) || 0)), 0);
        const over = allocated > total + 0.001;
        const estOf = (en) => {
          // a saved marker's real nested length outranks the area estimate
          if (en.markerLenCm > 0) return en.markerLenCm / 100;
          const area = piecesFor(en).reduce((s2, p) => s2 + (p.areaCm2 || 0) * (p.cutQty || 1), 0);
          return area / ((parseFloat(o.widthCm) || 120) * 0.72 * 100 * 100); // metres @ ~72% cutting efficiency
        };
        const linkedHere = entries.filter(en => en.fabricOrderId === o.id);
        const estNeed = linkedHere.reduce((s2, en) => s2 + estOf(en), 0);
        const roundHalf = (x) => Math.max(0.5, Math.ceil(x * 2) / 2);
        const autoFit = () => {
          if (!segs.length) { setToast("Add segments first — one per weft story."); return; }
          let from = parseFloat(segs[0].fromM) || 0;
          const next = segs.map(sg => {
            const est = entries.filter(en => en.fabricOrderId === o.id && en.segmentId === sg.id).reduce((s2, en) => s2 + estOf(en), 0);
            const len = roundHalf(est || 0.5);
            const out = { ...sg, fromM: +from.toFixed(1), toM: +(from + len).toFixed(1) };
            from += len;
            return out;
          });
          const need = from;
          const raised = need > (parseFloat(o.totalM) || 0);
          const totalM = raised ? String(Math.ceil(need)) : o.totalM;
          saveOrders(orders.map(x => x.id === o.id ? { ...x, segments: next, totalM } : x));
          setToast(`Segment lengths fitted to their garments — need ${need.toFixed(1)} m${raised ? `; total raised to ${Math.ceil(need)} m` : ` (total stays ${o.totalM} m — MOQ respected, ${((parseFloat(o.totalM) || 0) - need).toFixed(1)} m free)`}.`);
        };
        const addGarment = (sg, entryId) => {
          const en = entries.find(x => x.id === entryId);
          if (!en) return;
          saveEntries(entries.map(x => x.id !== entryId ? x : {
            ...x, fabricOrderId: o.id, segmentId: sg.id,
            vendor: o.vendor || x.vendor, warp: o.warp ? { ...o.warp } : x.warp,
            ...(sg.weft?.length ? { weft: sg.weft.map(w => ({ ...w })) } : {}),
          }));
          const others = entries.filter(x => x.fabricOrderId === o.id && x.segmentId === sg.id && x.id !== entryId);
          const est = others.reduce((s2, x) => s2 + estOf(x), 0) + estOf(en);
          const segLen = Math.max(0, (parseFloat(sg.toM) || 0) - (parseFloat(sg.fromM) || 0));
          if (est > segLen) {
            // grow this segment to fit, shift the later ones so the run stays contiguous
            const newLen = roundHalf(est);
            const delta = +(newLen - segLen).toFixed(1);
            const idx = segs.findIndex(x => x.id === sg.id);
            const next = segs.map((x, xi) => xi < idx ? x
              : xi === idx ? { ...x, toM: +((parseFloat(x.fromM) || 0) + newLen).toFixed(1) }
              : { ...x, fromM: +((parseFloat(x.fromM) || 0) + delta).toFixed(1), toM: +((parseFloat(x.toM) || 0) + delta).toFixed(1) });
            const need = parseFloat(next[next.length - 1].toM) || 0;
            const totalM = need > (parseFloat(o.totalM) || 0) ? String(Math.ceil(need)) : o.totalM;
            saveOrders(orders.map(x => x.id === o.id ? { ...x, segments: next, totalM } : x));
            setToast(`#${en.serial} linked — segment ${sg.name} extended by ${delta} m to fit.`);
          } else {
            setToast(`#${en.serial} ${en.name || ""} linked to segment ${sg.name}.`);
          }
        };
        return (
          <div key={o.id} style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 14, padding: 18 }} className="grid gap-3">
            {/* header */}
            <div className="flex items-center gap-3 flex-wrap">
              <span style={{ fontFamily: MONO, fontSize: 15, fontWeight: 700, color: C.blue }}>ORD-{o.serial}</span>
              <input value={o.name || ""} placeholder="order name / ref" onChange={e => upd(o.id, { name: e.target.value })}
                style={{ ...inputStyle, width: 170, padding: "6px 10px", fontSize: 14, fontWeight: 600 }} />
              <select value={o.vendor || ""} onChange={e => upd(o.id, { vendor: e.target.value })} style={{ ...inputStyle, width: "auto", padding: "6px 8px", fontSize: 13 }}>
                <option value="">vendor…</option>
                {vendors.map(v2 => <option key={v2} value={v2}>{v2}</option>)}
              </select>
              <span className="flex items-center gap-1" style={{ fontFamily: FONT, fontSize: 12, color: C.inkSoft }}>
                warp <Swatch color={o.warp?.color} onChange={c => upd(o.id, { warp: { ...(o.warp || {}), color: c } })} />
                <input value={o.warp?.type || ""} placeholder="type" onChange={e => upd(o.id, { warp: { ...(o.warp || {}), type: e.target.value } })}
                  style={{ ...inputStyle, width: 90, padding: "5px 8px", fontSize: 12 }} />
              </span>
              <span style={{ fontFamily: FONT, fontSize: 12, color: C.inkSoft }}>
                width <input value={o.widthCm || ""} inputMode="decimal" onChange={e => upd(o.id, { widthCm: e.target.value })} style={{ ...inputStyle, width: 62, padding: "5px 8px", fontSize: 12 }} /> cm
                &nbsp; total <input value={o.totalM || ""} inputMode="decimal" onChange={e => upd(o.id, { totalM: e.target.value })} style={{ ...inputStyle, width: 56, padding: "5px 8px", fontSize: 12 }} /> m
              </span>
              <select value={o.status || "Designed"} onChange={e => upd(o.id, { status: e.target.value })}
                style={{ ...inputStyle, width: "auto", padding: "6px 8px", fontSize: 13, fontWeight: 600, color: STATUS_COLORS[ORDER_STAGES.indexOf(o.status || "Designed") % STATUS_COLORS.length] }}>
                {ORDER_STAGES.map(st => <option key={st} value={st}>{st}</option>)}
              </select>
              <span style={{ fontFamily: MONO, fontSize: 11, color: C.inkSoft }}>
                ord <input type="date" value={o.orderDate || ""} onChange={e => upd(o.id, { orderDate: e.target.value })} style={{ ...inputStyle, width: 130, padding: "4px 6px", fontSize: 11 }} />
                f-up <input type="date" value={o.followUpDate || ""} onChange={e => upd(o.id, { followUpDate: e.target.value })} style={{ ...inputStyle, width: 130, padding: "4px 6px", fontSize: 11 }} />
              </span>
              <div className="flex-1" />
              <Btn kind="ghost" small onClick={autoFit}>⚖ Auto-fit lengths</Btn>
              <Btn kind="ghost" small onClick={() => { downloadBlob(`weave-order-ORD-${o.serial}.html`, "text/html", buildWeaveOrderHTML(o)); setToast("Weave sheet downloaded — vendor-facing: warp, width, segments. No garments on it."); }}>📄 Weave sheet</Btn>
              <Btn kind="ghost" small onClick={() => pushColours(o)}>↧ Push colours to garments</Btn>
              <button onClick={() => { if (window.confirm(`Delete ORD-${o.serial}? Linked garments keep their copied colours but lose the link.`)) { saveOrders(orders.filter(x => x.id !== o.id)); saveEntries(entries.map(en => en.fabricOrderId === o.id ? { ...en, fabricOrderId: "", segmentId: "" } : en)); } }}
                style={{ background: "none", border: "none", color: C.inkSoft, cursor: "pointer", fontSize: 14 }}>✕</button>
            </div>

            {/* proportional length bar — the weave run at a glance */}
            {total > 0 && (
              <div style={{ position: "relative", height: 40, borderRadius: 8, overflow: "hidden", border: `1px solid ${C.border}`, background: "repeating-linear-gradient(45deg, #F2EFE6, #F2EFE6 6px, #EAE6D8 6px, #EAE6D8 12px)" }}>
                {segs.map(sg => {
                  const from = parseFloat(sg.fromM) || 0, to = parseFloat(sg.toM) || 0;
                  const col = sg.weft?.[0]?.color || "#B9B29C";
                  return (
                    <div key={sg.id} title={`${sg.name}: ${from}–${to} m`}
                      style={{ position: "absolute", left: `${(from / total) * 100}%`, width: `${(Math.max(0, to - from) / total) * 100}%`, top: 0, bottom: 0, background: hexToRgba(col, 0.45), borderRight: `2px dashed ${C.mark}`, display: "flex", alignItems: "center", paddingLeft: 8, fontFamily: MONO, fontSize: 11, fontWeight: 700, color: C.ink, whiteSpace: "nowrap", overflow: "hidden" }}>
                      {sg.name} · {from}–{to} m
                    </div>
                  );
                })}
              </div>
            )}
            <div style={{ fontFamily: MONO, fontSize: 11, color: over ? C.mark : C.inkSoft }}>
              {allocated.toFixed(1)} of {total || "?"} m allocated to segments · garments need ~{estNeed.toFixed(1)} m{over ? " — ⚠ OVER the ordered length" : total ? ` · ${(total - allocated).toFixed(1)} m free` : ""}
            </div>

            {/* segments */}
            {segs.map(sg => {
              const segLen = Math.max(0, (parseFloat(sg.toM) || 0) - (parseFloat(sg.fromM) || 0));
              const inSeg = entries.filter(en => en.fabricOrderId === o.id && en.segmentId === sg.id);
              const estFor = estOf;
              const estTotal = inSeg.reduce((s2, en) => s2 + estFor(en), 0);
              const tight = estTotal > segLen;
              return (
                <div key={sg.id} className="flex items-center gap-3 flex-wrap" style={{ borderTop: `1px dashed ${C.border}`, paddingTop: 10 }}>
                  <input value={sg.name} onChange={e => updSeg(o.id, sg.id, { name: e.target.value })} style={{ ...inputStyle, width: 44, padding: "5px 6px", fontSize: 13, fontWeight: 700, textAlign: "center" }} />
                  <span style={{ fontFamily: MONO, fontSize: 12, color: C.inkSoft }}>
                    <input value={sg.fromM} inputMode="decimal" onChange={e => updSeg(o.id, sg.id, { fromM: e.target.value })} style={{ ...inputStyle, width: 52, padding: "4px 6px", fontSize: 12 }} />
                    –<input value={sg.toM} inputMode="decimal" onChange={e => updSeg(o.id, sg.id, { toM: e.target.value })} style={{ ...inputStyle, width: 52, padding: "4px 6px", fontSize: 12 }} /> m
                    &nbsp;({segLen.toFixed(1)} m)
                  </span>
                  <span className="flex items-center gap-1 flex-wrap">
                    <span style={{ fontFamily: MONO, fontSize: 10, color: C.inkSoft, textTransform: "uppercase" }}>weft</span>
                    {(sg.weft || []).map((w, wi) => (
                      <span key={wi} className="flex items-center gap-1">
                        <Swatch color={w.color} onChange={c => { const nw = [...sg.weft]; nw[wi] = { ...w, color: c }; updSeg(o.id, sg.id, { weft: nw }); }} />
                        <input value={w.type} placeholder="type" onChange={e => { const nw = [...sg.weft]; nw[wi] = { ...w, type: e.target.value }; updSeg(o.id, sg.id, { weft: nw }); }} style={{ ...inputStyle, width: 70, padding: "4px 6px", fontSize: 11 }} />
                        <button onClick={() => updSeg(o.id, sg.id, { weft: sg.weft.filter((_, j) => j !== wi) })} style={{ background: "none", border: "none", color: C.mark, cursor: "pointer" }}>✕</button>
                      </span>
                    ))}
                    <Btn kind="ghost" small onClick={() => updSeg(o.id, sg.id, { weft: [...(sg.weft || []), { type: "", color: "#D8CBB0" }] })} style={{ padding: "2px 8px", fontSize: 11 }}>+ colour</Btn>
                  </span>
                  <span className="flex items-center gap-1 flex-wrap" style={{ fontFamily: FONT, fontSize: 12 }}>
                    {inSeg.map(en => (
                      <span key={en.id} style={{ background: "#F4F1E8", border: `1px solid ${C.border}`, borderRadius: 999, padding: "2px 6px 2px 10px", fontFamily: MONO, fontSize: 11 }}>
                        #{en.serial} {en.name || ""} <span style={{ color: C.inkSoft }}>{en.markerLenCm > 0 ? "" : "~"}{estFor(en).toFixed(1)} m{en.markerLenCm > 0 ? " ✂" : ""}</span>
                        <button title="Unlink from this order" onClick={() => saveEntries(entries.map(x => x.id === en.id ? { ...x, fabricOrderId: "", segmentId: "" } : x))}
                          style={{ background: "none", border: "none", color: C.mark, cursor: "pointer", marginLeft: 2, fontSize: 11 }}>✕</button>
                      </span>
                    ))}
                    {inSeg.length === 0 && <span style={{ color: C.inkSoft, fontSize: 11 }}>none yet — pick from the dropdown →</span>}
                    {inSeg.length > 0 && (
                      <span style={{ fontFamily: MONO, fontSize: 11, fontWeight: 700, color: tight ? C.mark : "#2C7A4B" }}>
                        {tight ? "⚠" : "✓"} est {estTotal.toFixed(1)} / {segLen.toFixed(1)} m
                      </span>
                    )}
                    <select value="" onChange={e => { const v3 = e.target.value; if (v3) addGarment(sg, v3); e.target.value = ""; }}
                      style={{ ...inputStyle, width: "auto", padding: "4px 6px", fontSize: 11 }}>
                      <option value="">+ add garment…</option>
                      {entries.filter(en => !en.fabricOrderId || (en.fabricOrderId === o.id && !en.segmentId)).map(en => (
                        <option key={en.id} value={en.id}>#{en.serial} {en.name || "unnamed"} · {en.markerLenCm > 0 ? "" : "~"}{estOf(en).toFixed(1)} m</option>
                      ))}
                    </select>
                  </span>
                  <div className="flex-1" />
                  <button onClick={() => updSeg(o.id, sg.id, null) || saveOrders(orders.map(x => x.id !== o.id ? x : { ...x, segments: segs.filter(y => y.id !== sg.id) }))}
                    style={{ background: "none", border: "none", color: C.inkSoft, cursor: "pointer" }}>✕</button>
                </div>
              );
            })}
            <div>
              <Btn kind="ghost" small onClick={() => {
                const from = segs.length ? (parseFloat(segs[segs.length - 1].toM) || 0) : 0;
                const to = Math.min(total || from + 5, from + 5);
                const name = String.fromCharCode(65 + segs.length);
                saveOrders(orders.map(x => x.id !== o.id ? x : { ...x, segments: [...segs, { id: "sg" + Date.now().toString(36), name, fromM: from, toM: to, weft: [] }] }));
              }}>+ Segment (weft change)</Btn>
            </div>
          </div>
        );
      })}

      <div style={{ fontFamily: FONT, fontSize: 12, color: C.inkSoft }}>
        Garment metres are <b>estimates</b> from linked pattern areas at ~72% cutting efficiency — the Marker gives the exact
        figure once nested. Pick this order in Marker setup to draw the weft-change lines on the cutting table.
      </div>
    </div>
  );
}

/* ---------- main view ---------- */

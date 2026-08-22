import { useState } from "react";
import { C, FONT, MONO } from "./theme.js";
import { Btn, inputStyle } from "./ui.jsx";

/* ============================================================
   StockPanel — Purchases and Inventory as simple ledgers.
   One component, two kinds: "purchases" (item, description,
   price, qty, vendor, date, status) and "inventory" (adds
   qty-remaining and a garment link). Deliberately small per
   the agreed scope — fields will be refined with real use;
   storage is its own keys (db-purchases / db-inventory) so
   both ride the existing backup path automatically.
   ============================================================ */

const ST = ["Ordered", "Received"];

export function StockPanel({ kind, rows, saveRows, vendors, entries, setToast }) {
  const isInv = kind === "inventory";
  const prefix = isInv ? "INV" : "PUR";
  const [confirmDel, setConfirmDel] = useState(null);

  const nextSerial = () => rows.reduce((m, r) => Math.max(m, r.serial || 0), 0) + 1;
  const upd = (id, patch) => saveRows(rows.map(r => r.id === id ? { ...r, ...patch } : r));
  const add = () => saveRows([{
    id: prefix.toLowerCase() + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
    serial: nextSerial(), item: "", description: "", price: "", qty: "",
    ...(isInv ? { qtyLeft: "", garmentId: "" } : { status: "Ordered" }),
    vendor: "", date: new Date().toISOString().slice(0, 10), notes: "",
  }, ...rows]);

  const totalValue = rows.reduce((s, r) => s + (parseFloat(r.price) || 0) * (parseFloat(isInv ? (r.qtyLeft !== "" ? r.qtyLeft : r.qty) : r.qty) || 0), 0);

  const inp = (r, k, w, extra) => (
    <input value={r[k] ?? ""} onChange={e => upd(r.id, { [k]: e.target.value })}
      style={{ ...inputStyle, width: w, padding: "6px 8px", fontSize: 13 }} {...(extra || {})} />
  );
  const thS = { fontFamily: MONO, fontSize: 10, letterSpacing: "0.06em", textTransform: "uppercase", color: C.inkSoft, textAlign: "left", padding: "8px 10px", borderBottom: `1px solid ${C.border}`, whiteSpace: "nowrap" };
  const tdS = { padding: "6px 10px", borderBottom: `1px solid ${C.border}`, verticalAlign: "middle" };

  // low-stock: remaining under 20% of received
  const low = (r) => {
    const q = parseFloat(r.qty), l = parseFloat(r.qtyLeft);
    return isFinite(q) && isFinite(l) && q > 0 && l / q < 0.2;
  };

  return (
    <div className="grid gap-3">
      <div className="flex items-center gap-3 flex-wrap">
        <Btn kind="blue" small onClick={add}>+ Add {isInv ? "inventory item" : "purchase"}</Btn>
        <span style={{ fontFamily: MONO, fontSize: 11, color: C.inkSoft }}>
          {rows.length} item{rows.length !== 1 ? "s" : ""} · {isInv ? "stock value" : "total"} ₹{totalValue.toFixed(0)}
        </span>
        {isInv && rows.some(low) && (
          <span style={{ fontFamily: FONT, fontSize: 12, fontWeight: 700, color: "#B08015" }}>
            ⚠ {rows.filter(low).length} running low (under 20% left)
          </span>
        )}
      </div>
      <div style={{ overflowX: "auto", background: C.panel, border: `1px solid ${C.border}`, borderRadius: 14 }}>
        <table style={{ borderCollapse: "collapse", width: "100%", minWidth: isInv ? 980 : 820 }}>
          <thead><tr>
            <th style={thS}>{prefix}</th>
            <th style={thS}>Item</th>
            <th style={thS}>Description</th>
            <th style={thS}>Price</th>
            <th style={thS}>Qty</th>
            {isInv && <th style={thS}>Qty left</th>}
            {isInv && <th style={thS}>Garment</th>}
            <th style={thS}>Vendor</th>
            <th style={thS}>Date</th>
            {!isInv && <th style={thS}>Status</th>}
            <th style={thS}>Notes</th>
            <th style={thS}></th>
          </tr></thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.id} style={low(r) ? { background: "#FBF3E2" } : undefined}>
                <td style={{ ...tdS, fontFamily: MONO, fontSize: 11, color: C.blue, whiteSpace: "nowrap" }}>{prefix}-{r.serial}</td>
                <td style={tdS}>{inp(r, "item", 130)}</td>
                <td style={tdS}>{inp(r, "description", 180)}</td>
                <td style={tdS}>{inp(r, "price", 80, { inputMode: "decimal" })}</td>
                <td style={tdS}>{inp(r, "qty", 70, { inputMode: "decimal" })}</td>
                {isInv && <td style={tdS}>{inp(r, "qtyLeft", 70, { inputMode: "decimal", title: "Stock remaining — the row turns amber under 20%" })}</td>}
                {isInv && (
                  <td style={tdS}>
                    <select value={r.garmentId || ""} onChange={e => upd(r.id, { garmentId: e.target.value })}
                      style={{ ...inputStyle, width: 150, padding: "6px 8px", fontSize: 12 }}>
                      <option value="">—</option>
                      {entries.map(e => <option key={e.id} value={e.id}>#{e.serial} {e.name || "unnamed"}</option>)}
                    </select>
                  </td>
                )}
                <td style={tdS}>
                  <select value={r.vendor || ""} onChange={e => upd(r.id, { vendor: e.target.value })}
                    style={{ ...inputStyle, width: 120, padding: "6px 8px", fontSize: 12 }}>
                    <option value="">—</option>
                    {vendors.map(v => <option key={v} value={v}>{v}</option>)}
                    {r.vendor && !vendors.includes(r.vendor) && <option value={r.vendor}>{r.vendor}</option>}
                  </select>
                </td>
                <td style={tdS}><input type="date" value={r.date || ""} onChange={e => upd(r.id, { date: e.target.value })} style={{ ...inputStyle, width: 135, padding: "6px 8px", fontSize: 12 }} /></td>
                {!isInv && (
                  <td style={tdS}>
                    <select value={r.status || ""} onChange={e => upd(r.id, { status: e.target.value })}
                      style={{ ...inputStyle, width: 105, padding: "6px 8px", fontSize: 12 }}>
                      {ST.map(s => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </td>
                )}
                <td style={tdS}>{inp(r, "notes", 150)}</td>
                <td style={{ ...tdS, whiteSpace: "nowrap" }}>
                  {confirmDel === r.id ? (
                    <>
                      <button onClick={() => setConfirmDel(null)} style={{ background: "none", border: "none", color: C.inkSoft, cursor: "pointer", fontSize: 11, fontFamily: FONT }}>keep</button>
                      <button onClick={() => { saveRows(rows.filter(x => x.id !== r.id)); setConfirmDel(null); setToast(`${prefix}-${r.serial} deleted.`); }}
                        style={{ background: "none", border: "none", color: C.mark, cursor: "pointer", fontSize: 11, fontFamily: FONT, fontWeight: 700, marginLeft: 6 }}>delete</button>
                    </>
                  ) : (
                    <button onClick={() => setConfirmDel(r.id)} title="Delete" style={{ background: "none", border: "none", color: C.inkSoft, cursor: "pointer" }}>✕</button>
                  )}
                </td>
              </tr>
            ))}
            {!rows.length && (
              <tr><td colSpan={isInv ? 11 : 10} style={{ ...tdS, fontFamily: FONT, fontSize: 13, color: C.inkSoft, padding: 20 }}>
                Nothing here yet — press "+ Add" above. {isInv ? "Inventory tracks stock on hand; link items to garments so their material story stays connected." : "Purchases record what was bought; refine fields later as real use demands."}
              </td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

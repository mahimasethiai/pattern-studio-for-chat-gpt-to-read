import { useState } from "react";
import { C, FONT, MONO } from "./theme.js";

export function Btn({ children, onClick, kind = "solid", disabled, small, style }) {
  const base = {
    fontFamily: FONT, fontWeight: 600, borderRadius: 8,
    cursor: disabled ? "default" : "pointer",
    padding: small ? "6px 12px" : "10px 18px", fontSize: small ? 13 : 14,
    border: "1px solid transparent", opacity: disabled ? 0.45 : 1, ...style,
  };
  const kinds = {
    solid: { background: C.ink, color: C.onInk },
    blue: { background: C.blue, color: C.onInk },
    ghost: { background: "transparent", color: C.ink, border: `1px solid ${C.border}` },
    danger: { background: "transparent", color: C.mark, border: `1px solid ${C.mark}` },
    gold: { background: C.gold, color: C.ink },
  };
  return <button onClick={disabled ? undefined : onClick} disabled={disabled} style={{ ...base, ...kinds[kind] }}>{children}</button>;
}


export function Field({ label, children }) {
  return (
    <label className="block">
      <span style={{ fontFamily: MONO, fontSize: 11, letterSpacing: "0.08em", textTransform: "uppercase", color: C.inkSoft }}>{label}</span>
      <div className="mt-1">{children}</div>
    </label>
  );
}


export function Chips({ options, onPick }) {
  return (
    <div className="flex gap-1 flex-wrap mt-1">
      {options.map(o => (
        <button key={o} type="button" onClick={() => onPick(o)}
          style={{ fontFamily: FONT, fontSize: 11, padding: "3px 9px", borderRadius: 999, border: `1px solid ${C.border}`, background: "#FAFAF6", color: C.inkSoft, cursor: "pointer" }}>
          {o}
        </button>
      ))}
    </div>
  );
}


export const inputStyle = {
  width: "100%", padding: "9px 12px", borderRadius: 8,
  // Was `background: "#fff"` with `color: C.ink`. In a dark theme ink is
  // near-white, so that produced near-white text on a white field — the
  // control was there, just unreadable. Fields now use their own themed
  // surface, which also lets a field read as inset against its panel rather
  // than blending into it.
  border: `1px solid ${C.fieldBorder}`, background: C.field,
  fontFamily: FONT, fontSize: 14, color: C.ink, outline: "none",
};


export function Stat({ label, value, unit, accent, warn }) {
  return (
    <div style={{ padding: "10px 14px", borderRadius: 10, background: warn ? "#FBEAE4" : accent ? C.blueSoft : "#FAFAF6", border: `1px solid ${warn ? C.mark : C.border}` }}>
      <div style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase", color: C.inkSoft }}>{label}</div>
      <div style={{ fontFamily: MONO, fontSize: 20, fontWeight: 600, color: warn ? C.mark : accent ? C.blue : C.ink }}>
        {value}<span style={{ fontSize: 12, marginLeft: 3, color: C.inkSoft }}>{unit}</span>
      </div>
    </div>
  );
}



// Collapsible section: mono label header + one-line summary when closed.
// (Mirrors Motif Studio's Sect so both apps read the same way.)
export function Sect({ label, summary, defaultOpen, children }) {
  const [open, setOpen] = useState(defaultOpen ?? false);
  return (
    <div style={{ border: `1px solid ${C.border}`, borderRadius: 12, background: C.panel }}>
      <button onClick={() => setOpen(o => !o)}
        style={{ width: "100%", display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", background: "none", border: "none", cursor: "pointer", textAlign: "left" }}>
        <span style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.08em", textTransform: "uppercase", color: C.inkSoft, whiteSpace: "nowrap" }}>{label}</span>
        {!open && summary && <span style={{ fontFamily: FONT, fontSize: 12, color: C.inkSoft, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1 }}>{summary}</span>}
        <span style={{ marginLeft: "auto", color: C.inkSoft, fontFamily: MONO, fontSize: 11 }}>{open ? "▾" : "▸"}</span>
      </button>
      {open && <div style={{ padding: "0 14px 14px" }} className="grid gap-3">{children}</div>}
    </div>
  );
}

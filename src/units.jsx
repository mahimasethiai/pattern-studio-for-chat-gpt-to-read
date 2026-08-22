import { createContext, useContext, useEffect, useRef, useState } from "react";
import { inputStyle } from "./ui.jsx";

export const UnitContext = createContext({ unit: "cm", setUnit: () => {} });

export function useUnit() { return useContext(UnitContext); }


export function cmToUnit(cm, unit) {
  const v = typeof cm === "number" ? cm : parseFloat(cm);
  if (isNaN(v)) return NaN;
  if (unit === "in") return v / 2.54;
  if (unit === "mm") return v * 10;
  return v;
}

export function unitToCm(v, unit) {
  const n = typeof v === "number" ? v : parseFloat(v);
  if (isNaN(n)) return "";
  if (unit === "in") return String(n * 2.54);
  if (unit === "mm") return String(n / 10);
  return String(n);
}

export function unitLabel(unit) { return unit === "in" ? "in" : unit === "mm" ? "mm" : "cm"; }

export function fmtUnit(cm, unit, dp) {
  const v = cmToUnit(cm, unit);
  if (isNaN(v)) return "—";
  const d = dp != null ? dp : (unit === "mm" ? 0 : unit === "in" ? 2 : 1);
  return (Math.round(v * 10 ** d) / 10 ** d).toString();
}

// Editable length input: displays/accepts the active unit, but the value it
// reports via onCm is always a plain centimetre string — every calculation
// elsewhere in the app is untouched by which unit the person is looking at.

export function LenInput({ cm, onCm, unit, style, placeholder }) {
  const fmt = v => (v === "" || v === undefined || v === null ? "" : fmtUnit(v, unit, unit === "mm" ? 1 : 3));
  const [text, setText] = useState(() => fmt(cm));
  // Remembers the last cm value THIS input itself pushed out, so we can
  // tell "the value changed because I typed" from "the value changed for
  // some other reason" (switching pieces, a Reset button, toggling units).
  const lastPushed = useRef(cm);

  // Previously this input had no local buffer at all — it re-derived its
  // displayed text from `cm` via fmtUnit on every render. That's fine for a
  // COMPLETE number, but mid-decimal ("2.", or "2." about to become "2.5")
  // isn't a complete number: fmtUnit(unitToCm("2.")) round-trips back to
  // plain "2", so the very next render erased the "." the person just
  // typed, before they could type the digit after it — decimals were
  // impossible to enter, not just fiddly. Keeping the raw typed text in its
  // own state (only resynced from `cm` when it changes from OUTSIDE this
  // input) fixes that while still reporting a normalised cm value upward.
  useEffect(() => {
    if (cm !== lastPushed.current) {
      setText(fmt(cm));
      lastPushed.current = cm;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cm, unit]);

  return (
    <input value={text} inputMode="decimal" placeholder={placeholder}
      onChange={e => {
        const raw = e.target.value;
        setText(raw);
        if (raw === "") { lastPushed.current = ""; onCm(""); return; }
        // Only push a value once the text is at least a well-formed
        // (if possibly incomplete) decimal — "2.", "-", "" while typing
        // shouldn't round-trip through cm and come back reformatted.
        if (/^-?\d*\.?\d*$/.test(raw) && !isNaN(parseFloat(raw))) {
          const next = unitToCm(raw, unit);
          lastPushed.current = next;
          onCm(next);
        }
      }}
      style={style || inputStyle} />
  );
}

/* ================= shared UI ================= */

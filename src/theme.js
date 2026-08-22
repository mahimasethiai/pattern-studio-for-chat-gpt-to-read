/* ---------- themes ----------
   C's values are CSS custom properties rather than literal hex, so every
   existing `color: C.ink` keeps working untouched and a theme swap is just
   different variable values on a wrapper element. The alternative — routing
   every colour through React context — would have meant editing several
   hundred call sites across a dozen files, with a real chance of missing
   some and leaving them permanently light.

   Three levels, not two. "Medium" is the existing warm-paper look and stays
   the default, so nothing changes unless it's asked for. "Light" is the same
   palette pushed brighter and cooler for strong daylight or a projector.
   "Dark" is a genuine re-derivation, not an inversion: inverting a warm
   paper palette gives muddy browns, so the dark set is built around the
   cutting-mat green that already anchors the app's identity.

   RAW holds literal hex for the handful of places that do arithmetic on a
   colour (hexToRgba) or draw to a canvas, where var() is not a value the
   code can parse. */
export const RAW = {
  mat: "#31503E",
  chalk: "#F2EFE6",
  blue: "#3D5AC8",
  mark: "#D8502B",
  gold: "#D9A441",
  fabric: "#3D6350",
  ink: "#23221C",
};

export const THEMES = {
  light: {
    // The original studio palette, unchanged — warm paper on white.
    "--mat": "#31503E",
    "--mat-line": "rgba(255,255,255,0.10)",
    "--mat-line5": "rgba(255,255,255,0.22)",
    "--surface": "#F4F3EE",
    "--panel": "#FFFFFF",
    "--ink": "#23221C",
    "--ink-soft": "#6B6A60",
    "--ink-faint": "#8A887F",
    "--chalk": "#F2EFE6",
    "--blue": "#3D5AC8",
    "--blue-soft": "#E4E9FA",
    "--mark": "#D8502B",
    "--gold": "#D9A441",
    "--border": "#DEDCD2",
    "--border-soft": "#EBE9E0",
    "--fabric": "#3D6350",
    "--row-hover": "#F1EDE0",
    "--sunken": "#FAFAF6",
    "--panel-2": "#FCFBF7",
    "--zebra": "#FBFAF5",
    "--on-ink": "#FFFFFF",
    "--field": "#FFFFFF",
    "--field-border": "#D2D0C6",
    "--picker-filter": "none",
  },
  medium: {
    // A DIM theme, not a mid-grey one. A true 50% interpolation between
    // the light and dark surfaces lands near #848579, which is the classic
    // mid-tone trap: neither dark nor light text reaches 4.5:1 against it,
    // so body copy is unreadable whichever way you go. Lifting off the dark
    // end instead — the Light / Dim / Lights Out pattern — keeps a genuine
    // middle step while leaving room for text to contrast. Warmed toward
    // the cutting-mat green so it reads as the same studio, dimmed.
    "--mat": "#263B2E",
    "--mat-line": "rgba(255,255,255,0.08)",
    "--mat-line5": "rgba(255,255,255,0.19)",
    "--surface": "#2B2F26",
    "--panel": "#353A2F",
    "--ink": "#EFEBE0",
    "--ink-soft": "#B4B0A2",
    "--ink-faint": "#8B8879",
    "--chalk": "#3E4438",
    "--blue": "#A8B9F5",
    "--blue-soft": "#333A52",
    "--mark": "#F28E66",
    "--gold": "#E7BE68",
    "--border": "#4A5142",
    "--border-soft": "#3E4438",
    "--fabric": "#8FB79E",
    "--row-hover": "#3C4235",
    "--sunken": "#242820",
    "--panel-2": "#3A4034",
    "--zebra": "#30352B",
    "--on-ink": "#2B2F26",
    "--field": "#242820",
    "--field-border": "#525A49",
    "--picker-filter": "invert(1) brightness(1.6)",
  },
  dark: {
    // Built up from the cutting-mat green rather than inverted from the
    // paper palette — inverting warm neutrals produces muddy brown, losing
    // the studio character the palette exists to carry. Surfaces avoid pure
    // black and text avoids pure white, both of which raise strain.
    "--mat": "#16241C",
    "--mat-line": "rgba(255,255,255,0.07)",
    "--mat-line5": "rgba(255,255,255,0.16)",
    "--surface": "#14170F",
    "--panel": "#1D2018",
    "--ink": "#ECE7DA",
    "--ink-soft": "#A6A294",
    "--ink-faint": "#7C7A6F",
    "--chalk": "#262A20",
    "--blue": "#8FA5F0",
    "--blue-soft": "#232941",
    "--mark": "#E8734F",
    "--gold": "#E0B45C",
    "--border": "#31352A",
    "--border-soft": "#262A20",
    "--fabric": "#7FA890",
    "--row-hover": "#242820",
    "--sunken": "#191D15",
    "--panel-2": "#22261D",
    "--zebra": "#1A1E16",
    "--on-ink": "#14170F",
    "--field": "#12150E",
    "--field-border": "#3C4134",
    "--picker-filter": "invert(1) brightness(1.6)",
  },
};

export const THEME_NAMES = ["light", "medium", "dark"];

/** Apply a theme by writing its variables onto an element (the app root). */
export function applyTheme(el, name) {
  const vars = THEMES[name] || THEMES.medium;
  for (const [k, v] of Object.entries(vars)) el.style.setProperty(k, v);
  // color-scheme has to go on the DOCUMENT root, not the app's wrapper div.
  // Native UI that isn't a descendant of that div — the <option> list a
  // <select> pops up, scrollbars, date pickers, autofill — is rendered by
  // the browser against the document's scheme. Setting it on an inner
  // element leaves those rendering light: the field goes dark, then opening
  // it flashes a white dropdown. Both Tailwind and Bootstrap toggle at
  // <html> for the same reason.
  const dark = name === "dark" || name === "medium";
  if (typeof document !== "undefined") {
    document.documentElement.style.colorScheme = dark ? "dark" : "light";
    // Mirrors the wrapper's background up to <html> so overscroll bounce and
    // the area behind a short page match the theme instead of flashing white.
    document.documentElement.style.background = vars["--surface"];
  }
}

export const C = {
  mat: "var(--mat)",
  matLine: "var(--mat-line)",
  matLine5: "var(--mat-line5)",
  surface: "var(--surface)",
  panel: "var(--panel)",
  ink: "var(--ink)",
  inkSoft: "var(--ink-soft)",
  inkFaint: "var(--ink-faint)",
  chalk: "var(--chalk)",
  blue: "var(--blue)",
  blueSoft: "var(--blue-soft)",
  mark: "var(--mark)",
  gold: "var(--gold)",
  border: "var(--border)",
  borderSoft: "var(--border-soft)",
  fabric: "var(--fabric)",
  rowHover: "var(--row-hover)",
  // Recessed background for toolbars and control strips.
  sunken: "var(--sunken)",
  // Secondary panel tone, for cards sitting on top of a panel.
  panel2: "var(--panel-2)",
  // Alternating table row tint.
  zebra: "var(--zebra)",
  // Foreground for text/icons sitting ON an `ink` background. Must flip
  // with the theme: ink is near-black in light mode and near-white in
  // dark, so a hardcoded #fff becomes invisible on a dark theme.
  onInk: "var(--on-ink)",
  // Form-control surface. Kept separate from `panel` because a field must
  // read as inset against the panel it sits on; in dark themes that means
  // slightly darker than its container, not the same tone.
  field: "var(--field)",
  fieldBorder: "var(--field-border)",
};


export const FONT = `'Archivo', system-ui, sans-serif`;

export const MONO = `'IBM Plex Mono', ui-monospace, monospace`;

/* ---------- scales ----------
   Sizes were previously written inline at each use, which produced eleven
   distinct font sizes between 10 and 18px and paddings that didn't line up
   between neighbouring components. These give the existing look a spine
   without changing its character: same faces, same palette, fewer arbitrary
   values. Additive — existing literals still work, so adoption can be
   gradual rather than a risky sweep.

   The type scale is deliberately tight. This is a dense working tool, not a
   marketing page: the useful contrast is weight and colour, not size, so
   sizes step in small increments and hierarchy comes from T.weight and the
   three ink levels. */
export const T = {
  // size
  micro: 10.5,   // unit suffixes, timestamps
  meta: 11.5,    // captions, counts, helper text
  body: 13,      // default UI text
  cell: 13.5,    // table cell content
  title: 15,     // card and row titles
  head: 18,      // view heading
  // weight
  reg: 400,
  med: 600,
  bold: 700,
  // line-height
  tight: 1.2,
  normal: 1.45,
};

// 4px base. Most existing padding already lands on multiples of 4 or 6;
// this names them so new work stops inventing 5s and 7s.
export const S = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };

// Radii were 4/5/6/8/12/14/999 with no rule. Three steps plus pill.
export const R = { sm: 6, md: 10, lg: 14, pill: 999 };

// Very restrained: this UI reads as flat panels on a warm ground, and heavy
// shadows would fight that. Only for things that genuinely float.
export const E = {
  raised: "0 1px 2px rgba(35,34,28,0.06)",
  float: "0 6px 20px rgba(35,34,28,0.13)",
};


export const PIECE_TYPES = ["Front", "Back", "Sleeve", "Collar", "Collar stand", "Cuff", "Yoke", "Pocket", "Facing", "Waistband", "Placket", "Hood", "Panel", "Other"];

/* ================= math: homography ================= */


export const SET_PALETTE = ["#3D5AC8", "#D9A441", "#2C7A4B", "#B15FBD", "#3A9BA3", "#C2694B", "#6C6FA0", "#8FA33D"];

export function hexToRgba(hex, alpha) {
  // Colours from C are now CSS variables, which have no parseable channels.
  // Callers pass palette hexes almost everywhere, but a few use a C value as
  // a fallback (e.g. `setColors[x] || C.chalk`), and silently returning
  // rgba(NaN,NaN,NaN,a) would render as transparent — an invisible bug
  // rather than a loud one. Fall back to colour-mix, which the browser can
  // resolve from a variable.
  if (typeof hex !== "string" || !hex.startsWith("#")) {
    return `color-mix(in srgb, ${hex} ${Math.round((alpha ?? 1) * 100)}%, transparent)`;
  }
  const h = hex.replace("#", "");
  const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

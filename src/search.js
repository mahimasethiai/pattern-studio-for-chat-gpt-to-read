/* ============================================================
   search — parses the Database search box into structured terms.

   Plain words still work exactly as before (substring match across the
   row's text). On top of that, `field:value` narrows to one field:

       vendor:shanti              vendor contains "shanti"
       status:ordered             stage contains "ordered"
       type:kurta                 garment type contains "kurta"
       warp:cotton                warp yarn type contains "cotton"
       set:3                      set number is exactly 3
       vendor:"raj textiles"      quoted, so the space is part of the value
       -vendor:shanti             NOT this vendor
       vendor:                    vendor is EMPTY (find gaps)
       blue vendor:shanti         combine: free text AND a field term

   Terms combine with AND, which is what people expect from a filter box
   and matches how the existing dropdown filters already stack.

   Field names are resolved against the live schema rather than hardcoded,
   so a custom field called "Finish" is searchable as finish: the moment
   it's created — no separate registration step to forget.
   ============================================================ */

// Aliases for the core fields whose storage key isn't what someone would
// type. Everything else resolves by matching the field's own label or key.
const ALIASES = {
  type: "garmentTypes", types: "garmentTypes", garment: "garmentTypes",
  stage: "status",
  set: "setNo",
  no: "patternNo", number: "patternNo", pattern: "patternNo",
  note: "notes",
  colour: "warp", color: "warp",
};

const norm = (s) => String(s ?? "").trim().toLowerCase();

/** Split on spaces, but keep quoted runs together.
 *  Written as a manual scan rather than one regex: the value after a colon
 *  may legitimately be EMPTY (`vendor:` means "vendor is blank"), and a
 *  regex that requires a value silently drops that whole term — which is
 *  worse than useless, since the query then matches everything instead of
 *  the gaps the user was looking for. */
function tokenize(input) {
  const out = [];
  const s = String(input || "");
  let i = 0;
  while (i < s.length) {
    while (i < s.length && /\s/.test(s[i])) i++;
    if (i >= s.length) break;

    let neg = false;
    if (s[i] === "-" && i + 1 < s.length && !/\s/.test(s[i + 1])) { neg = true; i++; }
    else if (s[i] === "-") { i++; continue; } // a lone dash is not a term

    // Field prefix: a run of non-space word characters then a colon. The
    // prefix deliberately cannot contain a space — allowing one made
    // "kurta vendor:shanti" parse its prefix as "kurta vendor", swallowing
    // the free-text word. Multi-word labels are matched with the spaces
    // removed instead ("Garment No." -> garmentno:), which resolveField
    // handles.
    let key = null;
    const m = /^([A-Za-z][\w.-]*):/.exec(s.slice(i));
    if (m) { key = m[1]; i += m[0].length; }

    // Value: quoted run, or everything up to the next space.
    let value = "";
    if (s[i] === '"' || s[i] === "'") {
      const quote = s[i]; i++;
      const end = s.indexOf(quote, i);
      value = end === -1 ? s.slice(i) : s.slice(i, end);
      i = end === -1 ? s.length : end + 1;
    } else {
      const start = i;
      while (i < s.length && !/\s/.test(s[i])) i++;
      value = s.slice(start, i);
    }

    if (key === null && !value.trim()) continue; // nothing usable
    out.push({ neg, key, value });
  }
  return out;
}

/** Resolve a typed field name to a schema field, or null.
 *  Compares with spaces and punctuation stripped, so a field labelled
 *  "Garment No." is reachable as garmentno:, garment-no: or garmentNo:. */
export function resolveField(name, fields) {
  const flat = (s) => norm(s).replace(/[^a-z0-9]/g, "");
  const n = flat(name);
  const key = ALIASES[norm(name)] || name;
  const k = flat(key);
  return (fields || []).find(f => flat(f.key) === k || flat(f.label) === n || flat(f.key) === n) || null;
}

/** Parse a raw query string into { text, terms[] }. */
export function parseQuery(input, fields) {
  const tokens = tokenize(input || "");
  const text = [];
  const terms = [];
  for (const t of tokens) {
    if (!t.key) { text.push(norm(t.value)); continue; }
    const field = resolveField(t.key, fields);
    // An unrecognised prefix is treated as plain text rather than silently
    // dropping the term — typing "http://x" or a stray colon shouldn't make
    // rows quietly disappear.
    if (!field) { text.push(norm(t.key + ":" + t.value)); continue; }
    terms.push({ field, value: norm(t.value), neg: t.neg });
  }
  return { text, terms };
}

/** The searchable string for one field of one entry. */
export function fieldText(entry, field) {
  const v = field.core ? entry[field.key] : (entry.custom || {})[field.key];
  if (v == null) return "";
  if (Array.isArray(v)) {
    // weft is [{type,color}]; garmentTypes is ["Kurta"]
    return v.map(x => (x && typeof x === "object") ? [x.type, x.color].filter(Boolean).join(" ") : x).join(" ");
  }
  if (typeof v === "object") return [v.type, v.color].filter(Boolean).join(" "); // warp
  return String(v);
}

/** Does one entry satisfy a parsed query? */
export function matchesQuery(entry, parsed, haystack) {
  for (const t of parsed.text) {
    if (!haystack.includes(t)) return false;
  }
  for (const { field, value, neg } of parsed.terms) {
    const got = norm(fieldText(entry, field));
    // An empty value means "this field is blank" — the quickest way to find
    // missing data, and it reads naturally as `vendor:` with nothing after.
    const hit = value === "" ? got === "" : got.includes(value);
    if (hit === neg) return false;
  }
  return true;
}

/** Field names worth suggesting in the search box's help text. */
export function searchableNames(fields) {
  const names = (fields || []).filter(f => f.visible !== false).map(f => norm(f.label).replace(/\s+/g, ""));
  return [...new Set(["vendor", "stage", "type", "set", ...names])].slice(0, 8);
}

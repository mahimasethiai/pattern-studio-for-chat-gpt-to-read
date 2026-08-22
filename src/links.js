/* ============================================================
   links — the one place that knows how records relate.

   WHY THIS EXISTS

   The app has five link fields (dbGarmentId, fabricOrderId, segmentId,
   weaveDesignId, and the legacy `set` text field), and until this module
   every consumer resolved them itself. That produced three genuinely
   different answers to the same question:

     Database.piecesFor    p.dbGarmentId === entry.id
                             || (entry.linkedGroup && p.set === entry.linkedGroup)
     MarkerStudio          p.dbGarmentId === dbGarmentId          (no legacy path)
     Library.groupKeyFor   dbGarmentId first, else fall back to p.set

   Two real bugs came out of that spread — Marker Studio showing "no
   patterns linked" for a correctly linked garment, and Library dropping
   linked patterns into Ungrouped — found separately, in separate files,
   with the same root cause. Any new surface that needs "what links to
   what" should import from here rather than write a fourth interpretation.

   THE LEGACY `set` FIELD

   `pattern.set` is a free-text set name from before dbGarmentId existed.
   It is matched only as a FALLBACK, and only when the garment actually
   carries a linkedGroup to match against — a real link always wins, and a
   pattern with a real link to garment A is never also claimed by garment B
   just because their set names happen to agree.
   ============================================================ */

/** Display label for a garment: "#12 Kurta front" / "#12 unnamed".
 *  Hand-rolled in Database, Library, MarkerStudio and PatternDetail before
 *  this; keep it here so the serial format changes in one place. */
export function garmentLabel(g) {
  if (!g) return "";
  return `#${g.serial ?? "?"} ${g.name || "unnamed"}`;
}

/** True if `pattern` belongs to `garment`. The canonical definition. */
export function patternBelongsTo(pattern, garment) {
  if (!pattern || !garment) return false;
  if (pattern.dbGarmentId) return pattern.dbGarmentId === garment.id;
  // No real link — fall back to the legacy set name, but only when the
  // garment actually declares one. Without this guard, every unlinked
  // pattern with a blank set would match every garment with a blank
  // linkedGroup.
  return !!(garment.linkedGroup && pattern.set && pattern.set === garment.linkedGroup);
}

/** Every pattern in `index` belonging to `garment`. */
export function patternsForGarment(index, garment) {
  if (!Array.isArray(index) || !garment) return [];
  return index.filter(p => patternBelongsTo(p, garment));
}

/** The garment a pattern is linked to, or null. Real link only — a
 *  legacy set name is not enough to name one specific garment. */
export function garmentForPattern(garments, pattern) {
  if (!Array.isArray(garments) || !pattern?.dbGarmentId) return null;
  return garments.find(g => g.id === pattern.dbGarmentId) || null;
}

/** True if the pattern has a real Database link (not just a set name). */
export const isLinked = (pattern) => !!pattern?.dbGarmentId;

/** The fabric order an entry draws from, or null. */
export function orderForEntry(orders, entry) {
  if (!Array.isArray(orders) || !entry?.fabricOrderId) return null;
  return orders.find(o => o.id === entry.fabricOrderId) || null;
}

/** The specific segment of that order an entry is cut from, or null. */
export function segmentForEntry(orders, entry) {
  const ord = orderForEntry(orders, entry);
  if (!ord || !entry.segmentId) return null;
  return (ord.segments || []).find(s => s.id === entry.segmentId) || null;
}

/** Every entry drawing from a given order — the reverse direction, which
 *  had no shared implementation at all before. */
export function entriesForOrder(entries, orderId) {
  if (!Array.isArray(entries) || !orderId) return [];
  return entries.filter(e => e.fabricOrderId === orderId);
}

/** Summary of the Weave Studio design imported for an entry, or null. */
export function weaveDesignForEntry(weaveDesigns, entry) {
  if (!Array.isArray(weaveDesigns) || !entry?.weaveDesignId) return null;
  return weaveDesigns.find(d => d.designId === entry.weaveDesignId) || null;
}

/** Everything an entry points at, for "what would this affect" checks —
 *  e.g. before deleting, or to show a linkage summary. */
export function linkSummary({ entry, index = [], orders = [], weaveDesigns = [] }) {
  const patterns = patternsForGarment(index, entry);
  return {
    patterns,
    patternCount: patterns.length,
    order: orderForEntry(orders, entry),
    segment: segmentForEntry(orders, entry),
    weaveDesign: weaveDesignForEntry(weaveDesigns, entry),
  };
}

export async function sGet(key) {
  try { const r = await window.storage.get(key); return r ? JSON.parse(r.value) : null; }
  catch { return null; }
}

export async function sSet(key, val) { await window.storage.set(key, JSON.stringify(val)); }

export async function sDel(key) { try { await window.storage.delete(key); } catch { } }

/* ================= units ================= */
// Internal storage and all geometry math stay in centimetres, always.
// This layer only affects how numbers are displayed and typed by the user.


// Merge a patch into an existing settings-style record instead of replacing
// it wholesale — otherwise adding any future flag (e.g. "seeded") gets
// clobbered by the next unrelated write (Task 4 from the cross-app audit).
export async function sMerge(key, patch) {
  let cur = null;
  try { cur = await sGet(key); } catch { }
  const next = { ...(cur || {}), ...patch };
  await sSet(key, next);
  return next;
}

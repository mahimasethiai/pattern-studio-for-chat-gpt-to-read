import { useState, useEffect, useRef } from "react";
import { C, FONT, MONO } from "./theme.js";
import { sDel, sGet, sSet } from "./storage.js";
import { LenInput, fmtUnit, unitLabel, useUnit } from "./units.jsx";
import { Btn, Field, inputStyle } from "./ui.jsx";

export function FabricsView() {
  const { unit } = useUnit();
  const [list, setList] = useState([]);
  const [imgs, setImgs] = useState({});
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(null);
  const [deleteArm, setDeleteArm] = useState(null);
  const [msg, setMsg] = useState("");
  const camRef = useRef(null), galRef = useRef(null);

  useEffect(() => { (async () => {
    const l = (await sGet("fabric-list")) || [];
    setList(l);
    const im = {};
    for (const f of l) if (f.hasImg) { const u = await sGet("fabimg:" + f.id); if (u) im[f.id] = u; }
    setImgs(im);
    setLoading(false);
  })(); }, []);

  useEffect(() => {
    if (!deleteArm) return;
    const t = setTimeout(() => setDeleteArm(null), 2600);
    return () => clearTimeout(t);
  }, [deleteArm]);

  const addPhoto = async (f) => {
    if (!f) return;
    try {
      const url = URL.createObjectURL(f);
      const img = new Image();
      await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
      const scale = Math.min(1, 600 / Math.max(img.width, img.height));
      const cv = document.createElement("canvas");
      cv.width = Math.round(img.width * scale); cv.height = Math.round(img.height * scale);
      cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(url);
      setForm(fm => fm ? { ...fm, photo: cv.toDataURL("image/jpeg", 0.8) } : fm);
    } catch { setMsg("Couldn't read that image."); }
  };

  const saveFabric = async () => {
    if (!form.name.trim()) { setMsg("Give the fabric a name first."); return; }
    const id = "f" + Date.now().toString(36);
    try {
      if (form.photo) await sSet("fabimg:" + id, form.photo);
      const entry = {
        id, name: form.name.trim(),
        widthCm: parseFloat(form.widthCm) || 137,
        repX: parseFloat(form.repX) || 0, repY: parseFloat(form.repY) || 0,
        notes: form.notes, hasImg: !!form.photo, createdAt: new Date().toISOString(),
      };
      const next = [entry, ...list];
      await sSet("fabric-list", next);
      setList(next);
      if (form.photo) setImgs(m => ({ ...m, [id]: form.photo }));
      setForm(null);
      setMsg(`Saved "${entry.name}" — now selectable in Marker setup.`);
    } catch (e) { setMsg("Could not save: " + (e.message || "storage error")); }
  };

  const delFabric = async (id) => {
    const next = list.filter(f => f.id !== id);
    await sSet("fabric-list", next).catch(() => { });
    await sDel("fabimg:" + id);
    setList(next);
  };

  return (
    <div className="grid gap-4">
      <div className="flex items-end justify-between flex-wrap gap-3">
        <div>
          <h2 style={{ fontFamily: FONT, fontWeight: 700, fontSize: 22, color: C.ink }}>Fabric library</h2>
          <div style={{ fontFamily: MONO, fontSize: 12, color: C.inkSoft }}>
            {list.length} fabric{list.length !== 1 ? "s" : ""} — pick one in Marker setup to auto-fill width, repeat and photo.
          </div>
        </div>
        <Btn kind="blue" small onClick={() => setForm(form ? null : { name: "", widthCm: "137", repX: "", repY: "", notes: "", photo: null })}>
          {form ? "Close" : "+ Add fabric"}
        </Btn>
      </div>
      {msg && <div style={{ fontFamily: FONT, fontSize: 13, color: C.blue }}>{msg}</div>}

      {form && (
        <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 14, padding: 20 }} className="grid gap-4 sm:grid-cols-3">
          <Field label="Name">
            <input style={inputStyle} value={form.name} placeholder="Natural Eri Twill" onChange={e => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field label={`Width (${unitLabel(unit)})`}>
            <LenInput unit={unit} cm={form.widthCm} onCm={v => setForm({ ...form, widthCm: v })} />
          </Field>
          <Field label="Notes (lot, shrinkage…)">
            <input style={inputStyle} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} />
          </Field>
          <Field label={`Print repeat X (${unitLabel(unit)})`}>
            <LenInput unit={unit} cm={form.repX} onCm={v => setForm({ ...form, repX: v })} placeholder="blank if plain" />
          </Field>
          <Field label={`Print repeat Y (${unitLabel(unit)})`}>
            <LenInput unit={unit} cm={form.repY} onCm={v => setForm({ ...form, repY: v })} />
          </Field>
          <Field label="Photo (one repeat, straight-on)">
            <div className="flex items-center gap-2 flex-wrap">
              <input ref={camRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={e => { addPhoto(e.target.files?.[0]); e.target.value = ""; }} />
              <input ref={galRef} type="file" accept="image/*" className="hidden" onChange={e => { addPhoto(e.target.files?.[0]); e.target.value = ""; }} />
              <Btn kind="ghost" small onClick={() => camRef.current?.click()}>📷</Btn>
              <Btn kind="ghost" small onClick={() => galRef.current?.click()}>🖼</Btn>
              {form.photo && <img src={form.photo} alt="swatch" style={{ height: 38, borderRadius: 6, border: `1px solid ${C.border}` }} />}
            </div>
          </Field>
          <div className="sm:col-span-3 flex justify-end">
            <Btn kind="blue" onClick={saveFabric}>Save fabric</Btn>
          </div>
        </div>
      )}

      {loading ? (
        <div style={{ fontFamily: FONT, color: C.inkSoft, padding: 40, textAlign: "center" }}>Loading fabrics…</div>
      ) : list.length === 0 && !form ? (
        <div style={{ border: `2px dashed ${C.border}`, borderRadius: 14, padding: 40, textAlign: "center", background: C.panel }}>
          <div style={{ fontFamily: FONT, fontSize: 15, fontWeight: 600, color: C.ink }}>No fabrics yet.</div>
          <div style={{ fontFamily: FONT, fontSize: 13, color: C.inkSoft, marginTop: 6 }}>
            Photograph a swatch or one print repeat, note its width, and it becomes a one-tap choice on the cutting table.
          </div>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {list.map(f => (
            <div key={f.id} style={{ position: "relative", background: C.panel, border: `1px solid ${C.border}`, borderRadius: 14, overflow: "hidden" }}>
              <div style={{ height: 110, background: imgs[f.id] ? `url(${imgs[f.id]}) center/cover` : C.mat }} />
              <div style={{ padding: 12 }}>
                <div style={{ fontFamily: FONT, fontWeight: 700, fontSize: 15, color: C.ink }}>{f.name}</div>
                <div style={{ fontFamily: MONO, fontSize: 12, color: C.blue, marginTop: 4 }}>
                  {fmtUnit(f.widthCm, unit)} {unitLabel(unit)} wide{f.repX ? ` · repeat ${fmtUnit(f.repX, unit)}${f.repY ? "×" + fmtUnit(f.repY, unit) : ""} ${unitLabel(unit)}` : " · plain"}
                </div>
                {f.notes && <div style={{ fontFamily: FONT, fontSize: 12, color: C.inkSoft, marginTop: 4 }}>{f.notes}</div>}
              </div>
              <button onClick={() => deleteArm === f.id ? delFabric(f.id) : setDeleteArm(f.id)}
                style={{ position: "absolute", top: 8, right: 8, borderRadius: 8, border: "none", cursor: "pointer", padding: "3px 9px", fontFamily: FONT, fontSize: 11, fontWeight: 600, background: deleteArm === f.id ? C.mark : "rgba(35,34,28,0.55)", color: "#fff" }}>
                {deleteArm === f.id ? "Delete?" : "✕"}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ============================================================
   LIBRARY
   ============================================================ */


import { useState, useEffect, useRef, useMemo } from "react";
import { C, MONO } from "./theme.js";

export function Stage({ imgUrl, imgW, imgH, pxPerCm, children, onPointerDown, onPointerMove, onPointerUp, cursor, bg, hitTest, loupe }) {
  const svgRef = useRef(null);
  const wrapRef = useRef(null);
  const [vb, setVb] = useState(null); // null = fit whole image
  const [loupePos, setLoupePos] = useState(null); // { ix, iy, cx, cy }
  const ptrs = useRef(new Map());
  const pinch = useRef(null);
  const pending = useRef(null);
  const panDrag = useRef(null);
  const forwarded = useRef(false);

  const vbc = vb || { x: 0, y: 0, w: imgW };
  const vbH = vbc.w * imgH / imgW;
  const zoomLevel = imgW / vbc.w;
  const z = vbc.w / imgW;

  useEffect(() => {
    setVb(null); setLoupePos(null);
    ptrs.current.clear(); pinch.current = null; pending.current = null; panDrag.current = null; forwarded.current = false;
  }, [imgUrl, imgW, imgH]);

  const clampVb = (v) => {
    const w = Math.min(Math.max(v.w, imgW / 10), imgW);
    const h = w * imgH / imgW;
    const x = Math.min(Math.max(v.x, 0), Math.max(0, imgW - w));
    const y = Math.min(Math.max(v.y, 0), Math.max(0, imgH - h));
    return w >= imgW - 0.001 ? null : { x, y, w };
  };

  const clientToImg = (cx, cy) => {
    const rect = svgRef.current.getBoundingClientRect();
    return [vbc.x + ((cx - rect.left) / rect.width) * vbc.w, vbc.y + ((cy - rect.top) / rect.height) * vbH];
  };
  const toImg = (e) => clientToImg(e.clientX, e.clientY);

  const zoomBy = (factor, center) => {
    const c = center || [vbc.x + vbc.w / 2, vbc.y + vbH / 2];
    const w = vbc.w / factor;
    const h = w * imgH / imgW;
    const relX = (c[0] - vbc.x) / vbc.w, relY = (c[1] - vbc.y) / vbH;
    setVb(clampVb({ x: c[0] - relX * w, y: c[1] - relY * h, w }));
  };

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const onWheel = (e) => { e.preventDefault(); zoomBy(e.deltaY < 0 ? 1.25 : 0.8, clientToImg(e.clientX, e.clientY)); };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  });

  const flushPending = () => {
    const p = pending.current;
    if (!p) return;
    clearTimeout(p.timer);
    pending.current = null;
    forwarded.current = true;
    if (loupe) setLoupePos({ ix: p.pt[0], iy: p.pt[1], cx: p.cx, cy: p.cy });
    onPointerDown && onPointerDown(p.e, p.pt, vbc.w / imgW);
  };

  const endForwarded = (e) => {
    if (!forwarded.current) return;
    forwarded.current = false;
    setLoupePos(null);
    onPointerUp && onPointerUp(e, toImg(e), vbc.w / imgW);
  };

  const handleDown = (e) => {
    ptrs.current.set(e.pointerId, [e.clientX, e.clientY]);
    if (ptrs.current.size === 2) {
      if (pending.current) { clearTimeout(pending.current.timer); pending.current = null; }
      endForwarded(e);
      if (panDrag.current) clearTimeout(panDrag.current.holdTimer);
      panDrag.current = null;
      const [a, b] = [...ptrs.current.values()];
      pinch.current = { dist: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, vb: { ...vbc }, vbH, mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] };
      return;
    }
    if (ptrs.current.size > 2) return;
    const pt = toImg(e);
    const hit = hitTest ? hitTest(pt, z) : true;
    if (!hit) {
      // empty space: quick drag pans; press-and-hold places precisely (with magnifier);
      // a quick still tap is delivered as a click on release
      const holdTimer = setTimeout(() => {
        const P = panDrag.current;
        if (!P || P.moved) return;
        panDrag.current = null;
        forwarded.current = true;
        if (loupe) setLoupePos({ ix: P.pt[0], iy: P.pt[1], cx: P.cx, cy: P.cy });
        onPointerDown && onPointerDown(P.e, P.pt, z);
      }, 260);
      panDrag.current = { cx: e.clientX, cy: e.clientY, vb: { ...vbc }, vbH, moved: false, e, pt, holdTimer };
      return;
    }
    if (e.pointerType === "mouse") {
      forwarded.current = true;
      if (loupe) setLoupePos({ ix: pt[0], iy: pt[1], cx: e.clientX, cy: e.clientY });
      onPointerDown && onPointerDown(e, pt, z);
      return;
    }
    // touch on a target: buffer briefly so a starting pinch never causes a stray edit
    pending.current = { e, pt, cx: e.clientX, cy: e.clientY, timer: setTimeout(flushPending, 110) };
  };

  const handleMove = (e) => {
    if (ptrs.current.has(e.pointerId)) ptrs.current.set(e.pointerId, [e.clientX, e.clientY]);
    if (pinch.current && ptrs.current.size >= 2) {
      const [a, b] = [...ptrs.current.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1;
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const rect = svgRef.current.getBoundingClientRect();
      const P = pinch.current;
      const w = Math.min(Math.max(P.vb.w * (P.dist / d), imgW / 10), imgW);
      const h = w * imgH / imgW;
      const startImg = [P.vb.x + ((P.mid[0] - rect.left) / rect.width) * P.vb.w,
                        P.vb.y + ((P.mid[1] - rect.top) / rect.height) * P.vbH];
      setVb(clampVb({ x: startImg[0] - ((mid[0] - rect.left) / rect.width) * w, y: startImg[1] - ((mid[1] - rect.top) / rect.height) * h, w }));
      return;
    }
    if (panDrag.current) {
      const P = panDrag.current;
      if (!P.moved && Math.hypot(e.clientX - P.cx, e.clientY - P.cy) > 7) { P.moved = true; clearTimeout(P.holdTimer); }
      if (P.moved) {
        const rect = svgRef.current.getBoundingClientRect();
        const dx = ((e.clientX - P.cx) / rect.width) * P.vb.w;
        const dy = ((e.clientY - P.cy) / rect.height) * P.vbH;
        setVb(clampVb({ x: P.vb.x - dx, y: P.vb.y - dy, w: P.vb.w }));
      }
      return;
    }
    if (pending.current) {
      if (Math.hypot(e.clientX - pending.current.cx, e.clientY - pending.current.cy) > 8) flushPending();
      else return;
    }
    const pt = toImg(e);
    if (forwarded.current && loupe) setLoupePos({ ix: pt[0], iy: pt[1], cx: e.clientX, cy: e.clientY });
    onPointerMove && onPointerMove(e, pt, vbc.w / imgW);
  };

  const handleUp = (e) => {
    ptrs.current.delete(e.pointerId);
    if (pinch.current) { if (ptrs.current.size < 2) pinch.current = null; return; }
    if (panDrag.current) {
      const P = panDrag.current;
      panDrag.current = null;
      clearTimeout(P.holdTimer);
      if (!P.moved) {
        // still tap on empty space → deliver as a click
        onPointerDown && onPointerDown(P.e, P.pt, z);
        onPointerUp && onPointerUp(e, toImg(e), z);
      }
      return;
    }
    if (pending.current) flushPending();
    endForwarded(e);
  };

  const grid = useMemo(() => {
    if (!pxPerCm) return null;
    const lines = [];
    const swMinor = vbc.w / 1800, swMajor = vbc.w / 900;
    for (let x = 0; x <= imgW + 0.001; x += pxPerCm) {
      const major = Math.round(x / pxPerCm) % 5 === 0;
      lines.push(<line key={"v" + x} x1={x} y1={0} x2={x} y2={imgH} stroke={major ? C.matLine5 : C.matLine} strokeWidth={major ? swMajor : swMinor} />);
    }
    for (let y = 0; y <= imgH + 0.001; y += pxPerCm) {
      const major = Math.round(y / pxPerCm) % 5 === 0;
      lines.push(<line key={"h" + y} x1={0} y1={y} x2={imgW} y2={y} stroke={major ? C.matLine5 : C.matLine} strokeWidth={major ? swMajor : swMinor} />);
    }
    return lines;
  }, [pxPerCm, imgW, imgH, vbc.w]);

  return (
    <div ref={wrapRef} style={{ background: bg || C.mat, borderRadius: 12, padding: 10, position: "relative" }}>
      <svg ref={svgRef} viewBox={`${vbc.x} ${vbc.y} ${vbc.w} ${vbH}`}
        style={{ width: "100%", display: "block", borderRadius: 6, touchAction: "none", cursor: cursor || "crosshair" }}
        onPointerDown={handleDown} onPointerMove={handleMove} onPointerUp={handleUp} onPointerCancel={handleUp}>
        {imgUrl && <image href={imgUrl} x="0" y="0" width={imgW} height={imgH} opacity="0.92" />}
        {grid}
        {typeof children === "function" ? children(z) : children}
      </svg>
      <div style={{ position: "absolute", right: 18, top: 18, display: "flex", flexDirection: "column", gap: 6 }}>
        {[["+", () => zoomBy(1.5)], ["−", () => zoomBy(1 / 1.5)], ["⤢", () => setVb(null)]].map(([t, fn]) => (
          <button key={t} onClick={fn}
            style={{ width: 34, height: 34, borderRadius: 8, border: "none", background: "rgba(35,34,28,0.78)", color: "#fff", fontFamily: MONO, fontSize: 16, cursor: "pointer", touchAction: "manipulation" }}>{t}</button>
        ))}
      </div>
      {zoomLevel > 1.01 && (
        <div style={{ position: "absolute", left: 18, top: 18, fontFamily: MONO, fontSize: 11, color: "#fff", background: "rgba(35,34,28,0.6)", padding: "3px 8px", borderRadius: 6 }}>
          {zoomLevel.toFixed(1)}× · drag empty space to pan
        </div>
      )}
      {loupe && loupePos && (() => {
        const LO = 124;
        const rect = wrapRef.current?.getBoundingClientRect();
        if (!rect) return null;
        const region = Math.min(imgW / 12, vbc.w / 2.5);
        let lx = loupePos.cx - rect.left - LO / 2;
        let ly = loupePos.cy - rect.top - LO - 30;
        if (ly < 4) ly = loupePos.cy - rect.top + 30;
        lx = Math.max(4, Math.min(lx, rect.width - LO - 4));
        const lz = region / imgW;
        return (
          <div style={{ position: "absolute", left: lx, top: ly, width: LO, height: LO, borderRadius: "50%", overflow: "hidden", border: "3px solid #fff", boxShadow: "0 3px 14px rgba(0,0,0,0.45)", pointerEvents: "none", zIndex: 6, background: C.mat }}>
            <svg width={LO} height={LO} viewBox={`${loupePos.ix - region / 2} ${loupePos.iy - region / 2} ${region} ${region}`}>
              {imgUrl && <image href={imgUrl} x="0" y="0" width={imgW} height={imgH} />}
              {typeof children === "function" ? children(lz) : children}
              <line x1={loupePos.ix - region / 2} y1={loupePos.iy} x2={loupePos.ix + region / 2} y2={loupePos.iy} stroke={C.mark} strokeWidth={region / 90} opacity="0.85" />
              <line x1={loupePos.ix} y1={loupePos.iy - region / 2} x2={loupePos.ix} y2={loupePos.iy + region / 2} stroke={C.mark} strokeWidth={region / 90} opacity="0.85" />
            </svg>
          </div>
        );
      })()}
    </div>
  );
}

/* ============================================================
   CAPTURE WIZARD
   ============================================================ */


/* WHY buildTagCalibration refits each three-tile subset.
 *
 * Leave-one-out could not identify WHICH tile is misplaced (see
 * leave-one-out.mjs). Excluding a tile and refitting the remaining three does,
 * cleanly: only the subset that leaves out a misplaced tile comes back under
 * threshold, and when the entered spacings are what is wrong, none of them do.
 *
 * NaN below means that subset was refused. Note the all4 column now reports
 * the fit AFTER the shipped code has already dropped the bad tile — the
 * per-subset columns are the interesting part. */
import { SRC_W, SRC_H, makeCamera, renderScene, makeDetector } from "../scene.mjs";
import { buildTagCalibration, tagCmFromTileCm } from "../../src/tagcal.js";
const SPAN_W=300,SPAN_H=200,OFF=20,tileCm=8,tagCm=tagCmFromTileCm(tileCm);
const Himg=makeCamera(SPAN_W+40,SPAN_H+40);
const detect=await makeDetector();
const base={0:[OFF,OFF],1:[OFF+SPAN_W,OFF],2:[OFF+SPAN_W,OFF+SPAN_H],3:[OFF,OFF+SPAN_H]};
const render=(shift={})=>renderScene(SRC_W,SRC_H,Himg,Object.entries(base).map(([id,[cx,cy]])=>({id:Number(id),cx:cx+((shift[id]||[0,0])[0]),cy:cy+((shift[id]||[0,0])[1]),tileCm,rotDeg:0})),{SS:2});
const rmsOf=(dets,spanW=SPAN_W,spanH=SPAN_H)=>{
  const r=buildTagCalibration({detections:dets,tagSizeCm:tagCm,spanWCm:spanW,spanHCm:spanH});
  return r.ok?r.rmsCm:(r.__rms??null);
};
const show=(name,shift,spanW=SPAN_W,spanH=SPAN_H)=>{
  const dets=detect(render(shift),SRC_W,SRC_H);
  const full=buildTagCalibration({detections:dets,tagSizeCm:tagCm,spanWCm:spanW,spanHCm:spanH});
  const parts=[0,1,2,3].map(ex=>{
    const sub=dets.filter(d=>d.id!==ex);
    const r=buildTagCalibration({detections:sub,tagSizeCm:tagCm,spanWCm:spanW,spanHCm:spanH});
    return [ex, r.ok?r.rmsCm:NaN];
  });
  const vals=parts.map(p=>p[1]).filter(v=>isFinite(v)).sort((a,b)=>a-b);
  console.log(`${name.padEnd(26)} all4:${(full.ok?full.rmsCm:NaN).toFixed(4)}   ${parts.map(([ex,v])=>`-#${ex}:${v.toFixed(4)}`).join("  ")}   best/next=${(vals[1]/vals[0]).toFixed(2)}`);
};
console.log("cause                      shape residual (cm) of the 4-tile fit and of each 3-tile subset");
show("correct",{});
show("tile 1 shifted 4cm",{1:[4,0]});
show("tile 1 shifted 8cm",{1:[8,0]});
show("tile 1 shifted 16cm",{1:[16,0]});
show("tile 3 shifted 8cm",{3:[0,8]});
show("spanW 320 entered",{},320,SPAN_H);
show("spanW+H 320/220",{},320,220);

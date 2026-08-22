/* WHY buildTagCalibration does not use leave-one-out to find the bad tile.
 *
 * Asking each tile how far it lands from a fit of the others looks like the
 * obvious outlier test. It is not: with four tiles, three of the four fits
 * still CONTAIN the bad tile, so every tile ends up looking about equally
 * guilty. The ratio between the worst and the next worst stays around 1.1 no
 * matter how badly one tile is displaced, which is why the shipped code
 * refits each three-tile subset instead (see subset-attribution.mjs). */
import { SRC_W, SRC_H, makeCamera, renderScene, makeDetector, applyH, invert3 } from "../scene.mjs";
import { computeHomographyLS } from "../../src/geometry.js";
import { tagCmFromTileCm, tagLocalCorners, normalizeDetections } from "../../src/tagcal.js";
const SPAN_W=300,SPAN_H=200,OFF=20,tileCm=8,tagCm=tagCmFromTileCm(tileCm);
const Himg=makeCamera(SPAN_W+40,SPAN_H+40);
const detect=await makeDetector();
const base={0:[OFF,OFF],1:[OFF+SPAN_W,OFF],2:[OFF+SPAN_W,OFF+SPAN_H],3:[OFF,OFF+SPAN_H]};
function blur(g,w,h,r){const t=new Uint8Array(w*h),o=new Uint8Array(w*h);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){let s=0,n=0;for(let d=-r;d<=r;d++){const xx=x+d;if(xx>=0&&xx<w){s+=g[y*w+xx];n++;}}t[y*w+x]=s/n;}
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){let s=0,n=0;for(let d=-r;d<=r;d++){const yy=y+d;if(yy>=0&&yy<h){s+=t[yy*w+x];n++;}}o[y*w+x]=s/n;}return o;}
const loo=(dets,spanW,spanH)=>{
  const c={0:[0,0],1:[spanW,0],2:[spanW,spanH],3:[0,spanH]};
  const L=tagLocalCorners(tagCm);
  const W=[],I=[],O=[];
  for(const d of dets){for(let i=0;i<4;i++){W.push([c[d.id][0]+L[i][0],c[d.id][1]+L[i][1]]);I.push(d.corners[i]);O.push(d.id);}}
  const out={};
  for(const id of [...new Set(O)]){
    const w=[],im=[];for(let i=0;i<O.length;i++)if(O[i]!==id){w.push(W[i]);im.push(I[i]);}
    const Hi=invert3(computeHomographyLS(w,im));
    let m=0;for(let i=0;i<O.length;i++)if(O[i]===id){const[X,Y]=applyH(Hi,I[i][0],I[i][1]);m=Math.max(m,Math.hypot(X-W[i][0],Y-W[i][1]));}
    out[id]=m;
  }
  return out;
};
const render=(shift={},b=0)=>{const g=renderScene(SRC_W,SRC_H,Himg,Object.entries(base).map(([id,[cx,cy]])=>({id:Number(id),cx:cx+((shift[id]||[0,0])[0]),cy:cy+((shift[id]||[0,0])[1]),tileCm,rotDeg:0})),{SS:2});return b?blur(g,SRC_W,SRC_H,b):g;};
const show=(name,dets,spanW=SPAN_W,spanH=SPAN_H)=>{
  const v=loo(normalizeDetections(dets),spanW,spanH);
  const sorted=Object.entries(v).sort((a,b)=>b[1]-a[1]);
  console.log(`${name.padEnd(34)} ${sorted.map(([id,x])=>`#${id}:${x.toFixed(2)}`).join("  ").padEnd(46)}  top/next = ${(sorted[0][1]/sorted[1][1]).toFixed(2)}`);
};
console.log("cause                              leave-one-out per tile (cm)                    ratio");
const D=(g)=>detect(g,SRC_W,SRC_H);
show("correct",              D(render()));
show("tile 1 shifted 4cm",   D(render({1:[4,0]})));
show("tile 1 shifted 8cm",   D(render({1:[8,0]})));
show("tile 1 shifted 16cm",  D(render({1:[16,0]})));
show("tile 1 shifted 8cm diag", D(render({1:[6,6]})));
show("spanW entered 320 (true 300)", D(render()),320,SPAN_H);
show("spanW+spanH both +20",  D(render()),320,220);
show("blur r=2, 8cm tiles",   D(render({},2)));

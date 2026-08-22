/* Regenerates layout-photo.png, the synthetic "photo" the browser test feeds
   into the capture wizard: four 10cm tiles at the corners of a 300x200cm
   layout, seen from the tilted camera in scene.mjs. Checked in so the browser
   test needs no rendering step; rerun this only if the scene changes.

     node test/fixtures/make-layout-photo.mjs
*/
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { SRC_W, SRC_H, SPAN_W, SPAN_H, TILE_CM, scene, writePNG } from "../scene.mjs";

const out = join(dirname(fileURLToPath(import.meta.url)), "layout-photo.png");
writePNG(out, scene(), SRC_W, SRC_H);
console.log(`wrote ${out} — ${SRC_W}x${SRC_H}, spans ${SPAN_W}x${SPAN_H}cm, ${TILE_CM}cm tiles`);

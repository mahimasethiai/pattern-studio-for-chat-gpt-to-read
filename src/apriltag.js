/* ============================================================
   AprilTag detector adapter (tag36h11).

   Wraps the WASM build of AprilRobotics' detector — built from
   arenaxr/apriltag-js-standalone, shipped as public/apriltag_wasm.js
   + .wasm — behind a small interface:

     const det = await loadAprilTagDetector();
     det.detect(grayUint8Array, width, height)
       -> [{ id, corners: [[x,y] x4], center: [x,y] }]

   Everything below was checked against the real module rather
   than read out of documentation:

   - The wasm reports corners as {x,y} OBJECTS, in the order
     [bottom-left, bottom-right, top-right, top-left] in image
     coordinates (y down), and those roles ROTATE with the tag:
     a tile turned 90 deg moves each role with it. tagcal.js
     handles both facts; nothing here reorders anything.
   - Coordinates come back through a printf with "%.2f", so
     precision is 0.01px — plenty, but not more than that.
   - atagjs_detect returns a JSON ARRAY on success and a JSON
     OBJECT with an "error" key on failure. Both are valid JSON,
     so a naive parse quietly yields something non-iterable;
     the error case is turned into a thrown Error here.
   - The detector's own default quad_decimate is 2.0, which
     halves the image before finding quads and measurably
     coarsens corner positions. This runs on a still photo, not
     a video stream, so it uses decimate 1.0 and pays the time.

   The module is an emscripten UMD bundle, so it is loaded as a
   classic <script> (which sets window.AprilTagWasm) rather than
   imported — bundling it through Vite would break its own
   locate-the-.wasm logic.
   ============================================================ */

const BASE = (import.meta.env?.BASE_URL || "/").replace(/\/*$/, "/");
const WASM_JS = BASE + "apriltag_wasm.js";

let scriptPromise = null;
function loadScript() {
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise((resolve, reject) => {
    if (typeof document === "undefined") { reject(new Error("Tag detection needs a browser.")); return; }
    if (window.AprilTagWasm) { resolve(window.AprilTagWasm); return; }
    const s = document.createElement("script");
    s.src = WASM_JS;
    s.async = true;
    s.onload = () => window.AprilTagWasm
      ? resolve(window.AprilTagWasm)
      : reject(new Error("Tag detector loaded but did not register itself."));
    s.onerror = () => reject(new Error("Could not load the tag detector (" + WASM_JS + ")."));
    document.head.appendChild(s);
  });
  // A failed load must not be cached as a permanent failure — the next attempt
  // should be allowed to retry (offline first time, online the second).
  scriptPromise.catch(() => { scriptPromise = null; });
  return scriptPromise;
}

let detectorPromise = null;

/**
 * Load (once) and initialise the detector.
 * @param {object} [opts]
 * @param {number} [opts.decimate=1.0]  downsample factor before quad detection
 * @param {number} [opts.sigma=0.0]     low-pass blur; >0 helps very noisy photos
 * @returns {Promise<{ detect(gray: Uint8Array, w: number, h: number): object[] }>}
 */
export function loadAprilTagDetector({ decimate = 1.0, sigma = 0.0 } = {}) {
  if (detectorPromise) return detectorPromise;
  detectorPromise = (async () => {
    const factory = await loadScript();
    const M = await factory();
    const init = M.cwrap("atagjs_init", "number", []);
    const setOpts = M.cwrap("atagjs_set_detector_options", "number", ["number", "number", "number", "number", "number", "number", "number"]);
    const setBuf = M.cwrap("atagjs_set_img_buffer", "number", ["number", "number", "number"]);
    const detectRaw = M.cwrap("atagjs_detect", "number", []);
    if (init() !== 0) throw new Error("Tag detector failed to initialise.");
    // decimate, sigma, nthreads, refine_edges, max_detections, return_pose, return_solutions.
    // return_pose is 0 on purpose: pose needs camera intrinsics this app does
    // not have, and the calibration only ever uses the 2D corners.
    setOpts(decimate, sigma, 1, 1, 0, 0, 0);

    const decoder = new TextDecoder("utf-8");
    return {
      detect(gray, w, h) {
        if (!(gray instanceof Uint8Array) || gray.length < w * h) {
          throw new Error("Tag detection needs a grayscale buffer of w*h bytes.");
        }
        const buf = setBuf(w, h, w);
        if (!buf) throw new Error("Tag detector could not allocate an image buffer for this photo.");
        // HEAPU8 is re-read AFTER setBuf: allocating the buffer can grow the
        // wasm memory, which detaches any previously captured view.
        M.HEAPU8.set(gray.subarray(0, w * h), buf);
        const p = detectRaw();
        const len = M.getValue(p, "i32");
        if (!len) return [];
        const strPtr = M.getValue(p + 4, "i32");
        const json = decoder.decode(new Uint8Array(M.HEAPU8.buffer, strPtr, len));
        let parsed;
        try { parsed = JSON.parse(json); } catch { throw new Error("Tag detector returned output this build could not read."); }
        if (!Array.isArray(parsed)) throw new Error("Tag detector error: " + (parsed?.error || "unknown"));
        return parsed.map(d => ({
          id: Number(d.id),
          corners: (d.corners || []).map(c => [Number(c.x), Number(c.y)]),
          center: d.center ? [Number(d.center.x), Number(d.center.y)] : null,
        }));
      },
    };
  })();
  detectorPromise.catch(() => { detectorPromise = null; });
  return detectorPromise;
}

/**
 * Canvas -> single-channel grayscale, using the same luma weights as the rest
 * of this codebase's image code. Allocated once per call at full image size —
 * that is fine here because tag detection runs once per photo, not per piece
 * (see the codebase note about per-item full-image allocations).
 */
export function grayscaleFromCanvas(canvas) {
  const w = canvas.width, h = canvas.height;
  const d = canvas.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, w, h).data;
  const gray = new Uint8Array(w * h);
  for (let i = 0, j = 0; i < gray.length; i++, j += 4) {
    gray[i] = Math.round(0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2]);
  }
  return { gray, w, h };
}

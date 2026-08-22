# Tests for the AprilTag calibration

```
npm test                    # the node suites
npm run test:browser:setup  # once, to fetch a browser (see below)
npm run test:browser        # builds dist/, then runs everything
```

`npm install` deliberately does **not** download a browser — `puppeteer.config.cjs`
skips it, because otherwise every deploy build pulled 651MB it never used. So
the browser suite needs `npm run test:browser:setup` once per machine; without
it, that suite skips rather than failing.

There is no test framework here on purpose. Each suite is a plain script that
prints `PASS`/`FAIL` and sets an exit code, and `run.mjs` walks them.

## How these work, and why

The scenes are synthetic: tiles are placed at exactly known world positions,
projected through a known homography, and rasterised. That is the point —
ground truth is exact, so *"the calibration recovered 360.55cm where the truth
is 360.56cm"* is a measurement rather than an impression. What is **not**
synthetic is the detector: `render.mjs` loads the same
`public/apriltag_wasm.js` the browser loads, so these exercise the shipped
detector against the shipped maths in `src/`.

The camera is deliberately tilted and keystoned. A perfectly overhead shot
makes every calibration method look perfect and therefore tests nothing.

Every failure case is **constructed** rather than only checked for absence.
Two of them — a tile in the wrong place, and a mis-entered tape measurement —
were caught passing silently by an earlier version of `buildTagCalibration`, at
a cost of 7.8cm and 20cm of real error. Both now assert on the resulting
error, not just on ok/not-ok.

## Suites

| file | covers |
|---|---|
| `detector.test.mjs` | what the wasm really returns: `{x,y}` objects, corner order `BL BR TR TL`, roles rotating with the tag, the detected square being 0.8x the printed tile |
| `calibration.test.mjs` | `buildTagCalibration` end to end — accuracy, turned tiles, three tiles, misplaced tiles, wrong measurements, photo quality, saved-calibration replay, the LS solver |
| `print-sheet.test.mjs` | the generated printable sheet, rasterised from its own `<rect>` geometry and pushed back through the detector |
| `browser.test.mjs` | the capture wizard driven in Chromium against a built `dist/`: wasm loading over HTTP, canvas grayscale, the wizard's state flow, the IndexedDB round-trip, and that pre-tag saves still work |

## Measurements

`measure/` is not pass/fail. These are the scripts that produced the constants
in `src/tagcal.js`, kept so the numbers in its comments can be reproduced and
re-derived if the scene, the detector, or the photo resolution changes.

| file | the question it answers |
|---|---|
| `error-sweep.mjs` | how much real-world error does a given residual imply — where the refuse/warn thresholds come from |
| `photo-quality.mjs` | how far the residual floor moves on a grainy, compressed, dim or blurred photo — the safety margin under those thresholds |
| `leave-one-out.mjs` | why leave-one-out **cannot** identify which tile is misplaced |
| `subset-attribution.mjs` | why refitting each three-tile subset **can** |
| `tile-size.mjs` | how many pixels the black square needs — why the tile size defaults to 10cm |
| `old-vs-new.mjs` | the old corner card vs four tiles, on the same camera, at the same corner error |
| `accuracy-by-tile-size.mjs` | ground-truth accuracy across printed tile sizes |

## Fixtures

`fixtures/tag36_11_0000*.png` are the official tag36h11 bitmaps from
[AprilRobotics/apriltag-imgs](https://github.com/AprilRobotics/apriltag-imgs).
Do not regenerate them by hand — a single flipped bit produces a tag that
decodes as a different ID, or silently not at all.

`fixtures/layout-photo.png` is the rendered scene the browser test uploads.
Rerun `node test/fixtures/make-layout-photo.mjs` only if the scene changes.

# Task brief: replace bullseye calibration with AprilTag fiducials

> ## STATUS: COMPLETE
>
> Shipped in `b3f52f0` — `calMethod: "tags"` calibrates from four tag36h11
> tiles placed around the layout, alongside the existing `a4`, `target`,
> `distance` and `reuse` methods, which all still work.
>
> **This is no longer outstanding work.** It is kept because the *Data safety*
> and *Verification discipline* sections below still apply to anything else
> touching this codebase — those are the parts worth reading now. The build
> steps and sequencing are history.
>
> What shipped: `src/tagcal.js` (maths), `src/apriltag.js` (detector adapter),
> `public/apriltag_wasm.*` (the built detector), `buildTagSheetHTML` (printable
> tiles), and `test/` (suites plus the measurements the constants came from).
> Measured results: a true 360.56cm diagonal recovered as 360.55cm, and
> `extrapolationRatio` down from 15.1x to 1.1x on the same camera.
>
> Two silent bugs the verification caught, both worth knowing about because the
> same shape recurs in this project — a per-tile residual cannot detect that
> tile being misplaced (least squares absorbs it), and neither can
> leave-one-out; and a mis-entered tape measurement had to be separated from a
> harmless mis-entered tag size by refitting with the tag size free. See
> `NEXT-STEPS.md` and the comments in `src/tagcal.js`.
>
> One correction to what follows: the brief states that `src/apriltag.js`
> already existed as a documented adapter stub. **It did not exist** — no such
> file was in the repo, and the adapter was written from scratch against the
> real detector output. The instruction it came wrapped in was still the right
> one, and was followed: the return shape was confirmed by logging an actual
> detection before anything relied on it (`test/detector.test.mjs` now asserts
> it permanently).

Context for whoever (or whatever) picks this up. Read this fully before writing code.

---

## The goal

Replace the current printed-bullseye calibration target with AprilTag fiducial
markers, and restructure calibration around **4 separate tiles placed AROUND the
pattern layout** rather than one small card in a corner.

This is not a cosmetic swap. It fixes three confirmed problems at once:

1. **Corner-identity guessing.** The current code infers which detected point is
   top-left/top-right/etc. purely from geometry (`orderCorners`, smallest x+y =
   top-left). Every AprilTag carries its own ID and orientation, so corner
   identity becomes a lookup, not a guess. `orderCorners`/`orderTargets` should
   become unnecessary for the tag path.
2. **Extrapolation error.** Measured on a real user photo: the calibration
   reference spanned ~27.5cm diagonal while photographed content spanned ~340cm
   — a 12.4x extrapolation ratio. A homography is exact at its 4 reference
   points and degrades with distance from them, so pieces far from a small
   corner-placed reference are the least accurate. Separate tiles placed around
   the layout shrink that ratio dramatically. (There is already a warning for
   this in `runCalibration`, keyed on `res.extrapolationRatio > 2.5`.)
3. **Detection fragility.** The current bullseye detector is a hand-rolled
   ring-pattern matcher. AprilTag detection is a mature, subpixel-accurate,
   perspective- and occlusion-robust algorithm.

A shipping commercial competitor (PatternScan Pro) uses exactly this design —
four ~8cm QR-code-like reference tiles placed around the pattern, with one
designated "lead" tile whose arrows define orientation. Treat that as
convergent evidence this is the right architecture, and consider a lead-tile
equivalent (e.g. lowest tag ID defines "up").

---

## Build steps (these need real network access)

```
git clone https://github.com/emscripten-core/emsdk.git
cd emsdk && ./emsdk install latest && ./emsdk activate latest
source ./emsdk_env.sh

git clone --recursive https://github.com/arenaxr/apriltag-js-standalone.git
cd apriltag-js-standalone && make apriltag_wasm.js
```

Produces `apriltag_wasm.js` + `apriltag_wasm.wasm`. Put both in `public/` so
Vite serves them as static assets.

**Print tags from the official source only:** https://github.com/AprilRobotics/apriltag-imgs
(tag36h11 family). Do not hand-generate tag bit patterns — a single wrong bit
makes a tag silently undetectable.

~~`src/apriltag.js` already exists as an adapter stub with a documented
interface (`loadAprilTagDetector()` → `{ detect(gray, w, h) }` returning
`[{ id, corners: [[x,y] x4] }]`). The implementation blocks in it are written
from documentation and **have never been run** — verify the actual return shape
by logging a real detection result before trusting them.~~

**Correction (post-implementation): `src/apriltag.js` did not exist.** The file
was not in the repo and there was no stub to check. The interface named above
is the one that was built, so the description was accurate as a specification —
just not as a statement about the repo.

The warning attached to it was the valuable part, and it was right to heed:
the real detector returns corners as `{x, y}` **objects**, ordered
`[bottom-left, bottom-right, top-right, top-left]` with those roles rotating
with the tag — none of which matches what the interface above suggests. Both
facts were established by logging real detections, and `test/detector.test.mjs`
now asserts them so they cannot quietly drift.

---

## Data safety — read this before touching storage

**The "database" is IndexedDB in the user's browser** (see `src/main.jsx`, which
wraps `idb-keyval` as `window.storage`). It is per-device and persists
independently of deploys. Deploying code cannot delete it. There is no server
database and no migration to run.

**Keys in use:** `db-entries`, `db-inventory`, `db-orders`, `db-purchases`,
`db-schema`, `db-vendor-meta`, `db-weave-designs`, `db-lastEditAt`,
`pattern-index`, `pattern:*`, `img:*`, `marker-list`, `marker:*`, `fabric-list`,
`fabimg:*`, `garment-groups`, `motif-cache`, `weave-exchange:*`,
`app-settings`, `ai-settings`, `capture-settings`, `drive-settings`,
`grain-policy`, `last-calibration`.

**This task should touch exactly one of them: `last-calibration`.** If a change
starts reaching for any other key, stop — that's scope creep into user data and
almost certainly a mistake.

`last-calibration` currently looks like:

```js
{ a4Pts, worldMethod: "a4" | "target", sheetW?, sheetH?, srcW, srcH, savedAt }
```

Follow the existing precedent when extending it: `runCalibration` reads
`lastCal.worldMethod || "a4"` and `Number(lastCal.sheetW) || 21`, so a save
written by an older build still works. Do the same for any new tag-based
fields — **never** assume a field exists on a stored object.

**Do not silently reinterpret old saves.** A calibration saved under the
bullseye system must not be read as if it were tag-based; if it can't be
handled, ignore it and make the user recalibrate rather than producing
confidently wrong measurements.

---

## Verification discipline (this is not optional — it caught real bugs)

This codebase has a pattern of bugs that "look fine" and fail silently. The
following practices caught genuine ones and should continue:

- **Test numerically against real data, not just synthetic.** Port the algorithm
  to a script and run it against an actual user photo before claiming it works.
  A fix that was reasoned about but never executed has repeatedly turned out
  wrong here — including one this session that made things *worse* and had to be
  reverted after measurement showed it.
- **Verify a fix actually fixes the failure case**, not just that it doesn't
  break the good case. Construct the failure (synthetically if needed), confirm
  it fails before and passes after.
- **`Math.max(...bigArray)` blows the call stack at real data scale.** Hit twice
  in this codebase. Use a manual loop for max/min over anything that scales with
  image size or piece count.
- **`onClick={fn}` passes the click event as the first argument.** Any function
  with a real first parameter wired as a bare `onClick={fn}` silently receives an
  event object. Caused a real "button does nothing" bug here.
- **Never allocate per-pixel arrays sized to the whole image inside a per-item
  loop.** A `work.w * work.h` array allocated once per detected piece froze the
  browser tab hard enough to look like a hang. Work in bounding-box-local
  coordinates and translate the result.

### Known false positives in brace/balance checking

If you run a bracket-balance scan over `CaptureWizard.jsx`, it will report
mismatches around JSX prose containing apostrophes (`Don't`, `haven't`). These
are **false positives** — the scanner treats `'` as a string delimiter. Always
isolate the specific function you edited and check that in isolation before
believing a flag. Ternary-heavy JSX trips naive JSX tag pairers the same way.

---

## Suggested sequencing

1. Build the WASM, get `loadAprilTagDetector()` returning real detections on a
   test photo. Log the raw output and confirm the shape matches the adapter's
   assumption. **Stop and verify here before going further.**
2. Add a new `calMethod` value (e.g. `"tags"`) alongside the existing `"a4"`,
   `"target"`, `"reuse"`, `"distance"`. Do not repurpose `"target"` — that means
   the old bullseye sheet and old saves reference it.
3. Build the world-point template from detected tag IDs. Tag physical size and
   layout must be user-configurable (tile size, and spacing/positions) — the
   hardcoded-dimension assumption is exactly what caused a confirmed calibration
   bug earlier in this project.
4. Keep every existing calibration method working. This is additive. A user
   mid-project with a saved bullseye calibration must not be broken by it.
5. Test on a Cloudflare **preview** deployment first. Note: preview runs on a
   different subdomain, therefore a different browser origin, therefore a
   separate empty IndexedDB — good isolation, but it means you're testing with
   no existing data. Back up (`ps-drive.js` handles Drive backup) before testing
   against real data on production.

---

## Definition of done

- A real photo with 4 AprilTags calibrates correctly, verified by measuring a
  known real-world distance in the result and comparing against a tape measure.
- `extrapolationRatio` on a realistic layout is meaningfully lower than the
  ~12.4x measured with the old corner-placed card.
- Existing saved calibrations still load, or are cleanly rejected — never
  misread.
- All other calibration methods still work.
- No IndexedDB key other than `last-calibration` has been written to.

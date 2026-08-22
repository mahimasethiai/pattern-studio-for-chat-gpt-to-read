# Next steps after the AprilTag calibration work

Hand this to Claude Code. Tasks are ordered by value; 1–3 are small, 4 is a
bigger investigation. Do them independently — none depends on another.

Note: whoever wrote this does not have the post-AprilTag repo state. Before
acting on any task, **check whether it's already done** and say so rather than
duplicating existing work.

---

## 1. Retire APRILTAG-TASK.md

That file described the AprilTag work as an outstanding task. It's now
complete, so a future session could read it as still-pending work.

Either delete it, or (preferred) add a clear `STATUS: COMPLETE` header at the
top with a one-line summary of what shipped. Its "Data safety" and
"Verification discipline" sections are still accurate and worth keeping for any
future work on this codebase — don't lose those if you delete the rest.

---

## 2. Surface the recovered tag size in the calibration UI

**This is the highest-value item here.** Reason:

The AprilTag verification established that if both tape spacings are
mis-measured by the same proportion, the homography absorbs it exactly and no
residual can detect it. Every measurement the app produces would then be wrong
by that same proportion — silently, uniformly, and invisibly. The recovered tag
size is the *only* signal that catches this.

It's reported today, but reported isn't the same as noticed. Make it
impossible to miss:

- Show the recovered tag size in the calibration confirmation/preview step,
  next to the size the user entered, so the comparison is right there.
- If recovered and entered differ by more than a few percent, say plainly what
  that implies: the tape spacings are likely mis-measured by roughly that same
  proportion, and every measurement will be off by it. Recommend re-measuring
  the spacings rather than adjusting the tag size.
- Keep the wording concrete ("you entered 10.0cm, recovered 7.3cm — about 27%
  off"), not a generic "check your calibration" warning.

Pick the threshold from the sensitivity numbers already measured during the
AprilTag work rather than choosing one freshly — and state in a comment which
measurement it came from, matching the convention already established there.

---

## 3. Make the independent measurement check easy to reach

Recovering 360.56cm as 360.55cm shows the maths is internally consistent. It
does not prove the measurements are *true* — if the ground truth came from the
same tape numbers entered into the app, that check is partly circular. The
independent check is: measure a real pattern piece with a tape, compare against
the app's number for that piece.

`CaptureWizard` already has a verify/check-measurement feature (look for
`checkPts` / `verifyVals`). Don't rebuild it. Instead:

- Confirm it still works correctly under `calMethod: "tags"`.
- After a tags calibration succeeds, prompt the user once to spot-check one
  real piece against a tape measure, linking straight to that existing feature.

Keep it a nudge, not a gate.

---

## 4. Investigate lens distortion (investigate first — do not build yet)

The one known remaining accuracy ceiling. PatternScan Pro (a shipping
competitor solving the same problem) requires a separate checkerboard
calibration profile for *uploaded* photos specifically — the category Pattern
Studio falls into, since it captures via a file picker and gets no camera
metadata.

Before building anything, **measure whether it actually matters here.** Phone
lenses distort most toward the frame edges, so:

- Take a photo where the layout fills most of the frame (not a small central
  region), calibrate, and probe error at the corners and edges specifically —
  not just near the tags.
- Compare against the ≤0.01cm probe error already measured. If edge error is
  comparable, distortion isn't the limiting factor and this can be dropped.
- If edge error is materially worse, that quantifies the problem and justifies
  the work.

Report the numbers before writing any correction code. This project has a
consistent pattern of fixes that looked right, were never measured, and turned
out to be wrong or actively harmful — including one that made detection worse
and had to be reverted after measurement showed it.

---

## 5. Write a fresh handoff document

`HANDOFF-pattern-studio.md` predates this whole line of work and is
substantially out of date. Replace it, following its existing format. It should
cover:

**Calibration (largely rewritten):**
- AprilTag calibration: what shipped, the misfit-detection finding (per-tile
  residuals against a fit the tile is part of cannot detect a misplaced tile —
  least squares absorbs it), why leave-one-out was rejected on measurement, and
  the 3-tile-subset refit that replaced it.
- The uniform-scale ambiguity and why recovered tag size is the only signal.
- The earlier world-template bug: auto-detected target markers span 14.6×23.3cm
  between bullseye centres, not the full 21×29.7cm page, and were being fed to
  the homography as if they were page corners. Fixed by splitting `calMethod`
  into `"a4"` vs `"target"`.
- Manual A4 tap now has a user-editable real sheet size instead of assuming
  true A4.
- The extrapolation-ratio warning, and that it went 15.1x → 1.1x with tags.

**Piece detection (partially fixed, still the weakest area):**
- Padding pixels in the rectified canvas now carry alpha 0, and
  `autoDetectPieces` treats alpha 0 as known background. Previously the
  paper-toned padding fill was read as foreground and bridged separate pieces
  into one large false blob along the canvas edge.
- Auto-detect no longer duplicates on repeated presses; pieces carry a
  `_source` tag (`auto` / `ai` / manual) and re-running replaces only its own
  prior results.
- New multi-select mode: bulk delete, "select all auto-detected", and merge.
- Merge's closing radius is computed from the measured gap (MST over pairwise
  gaps, +30% margin) rather than a fixed 1.5mm. The fixed value silently failed
  to bridge real gaps ≥5mm, and `maskToOutline` traces only the first connected
  blob — so merge quietly returned one piece instead of the union.
- **Still unresolved:** detection accuracy on cluttered layouts with many
  touching pieces. This is the oldest open problem in the project.

**Gemini segmentation (built, blocked):**
- `runGeminiSegment` exists and is wired end to end.
- Blocked on a real finding: the API returned masks as PaliGemma-style codebook
  tokens (`<start_of_mask><seg_33>…`), not the documented base64 PNG. Decoding
  those needs a specific VAE decoder (`vae-oid.npz` in Google's reference code).
  The prompt was tightened to demand a rendered PNG explicitly, and the code now
  detects and names the token format in the console — but **whether the prompt
  fix works has never been confirmed.** Verify this before building on it.
- Backend fallback chain fixed: it previously only advanced on 404-style errors,
  so a 429/503 "high demand" failed instantly despite fallbacks being
  configured. Now retries once, then tries the next model. Removed
  `gemini-2.0-flash` (shut down June 1 2026) and `gemini-flash-latest`
  (documented as experimental with *more* restrictive rate limits — the worst
  thing to fall back to during a capacity error).

**Other fixes:**
- `LenInput` (`units.jsx`): decimals were impossible to type anywhere in the
  app. The input re-derived its text from the numeric value each keystroke, so
  a trailing "." was stripped before the next digit could be typed. Now keeps a
  local text buffer and only resyncs on external changes.
- Capture-quality checks: exposure and glare detection added alongside the
  existing sharpness check, combined into one message. Thresholds verified
  against real photos (clear) and synthetic dark/glare versions (both fired).

**Carry forward the conventions section** from the old handoff — the
`Math.max(...bigArray)` stack overflow, the `onClick={fn}` event-argument trap,
the fit-to-screen pattern, `dbGarmentId` vs legacy `.set`, and the balance-
checker false positives (apostrophes in JSX prose). Add the two learned since:

- **Never allocate a full-image-sized array inside a per-item loop.** A
  `work.w * work.h` allocation per detected piece froze the browser tab hard
  enough to look like a hang — and because `busy` never cleared, every other
  button appeared broken too. One bug, several symptoms. Work in
  bounding-box-local coordinates and translate the result.
- **A validity check that passes for structural reasons is worse than none.**
  The misfit check that couldn't see a misplaced tile is the clearest case, but
  the same shape recurs throughout this project: the fixed merge radius, the
  fallback chain that never fired, the padding fill read as foreground. When
  adding a check, construct the failure it's meant to catch and confirm it
  actually fires.

# Pattern Studio

Digitize garment sewing patterns from photos, catalog them, nest them on fabric with true polygon nesting, and print cutting layouts at true scale — entirely in the browser, no server required.

## Features

- Photograph all pieces of a garment in one shot; an A4 sheet in the frame calibrates the whole photo (perspective-corrected homography, real-world scale).
- Auto-detect piece outlines (contrast-based edge detection; the A4 sheet is recognised and excluded). Every detected outline stays fully editable.
- Reusable calibration for fixed camera setups — swap pieces, shoot, skip corner-tapping.
- Auto-numbered catalog (your prefix + 001, 002…), piece sections (Front / Sleeve / Collar…), pattern sets, search.
- Optional AI piece-type suggestions (needs an Anthropic API key, see below).
- Marker studio: fabric width/length, quantities, gap, grain policy → **true polygon nesting** (pieces collide by their real outlines, gap enforced via polygon offsetting). Drag / rotate / flip / lock, polygon-accurate overlap warnings, print-repeat grid with snap-to-repeat for stripe & motif matching, efficiency %.
- Save and reopen markers.
- True-size output: SVG (1 unit = 1 cm) and tiled A4 / A3 print pages with 1 cm glue overlap and a 5 cm calibration bar on every page.
- All data stays on your device in IndexedDB.

## Deploy — entirely in the browser

You never need a terminal. Cloudflare Pages runs the build for you.

### 1. Put this code on GitHub

1. On github.com: **New repository** → name it `pattern-studio` → Create.
2. Press **`.`** (the period key) while viewing the empty repo — this opens **github.dev**, a full VS Code editor in your browser. (Or use *Add file → Upload files* and drag everything in.)
3. Recreate/upload all the files from this project, keeping the folder structure:
   ```
   package.json
   vite.config.js
   index.html
   .gitignore
   README.md
   public/manifest.webmanifest
   src/main.jsx
   src/App.jsx
   functions/api/claude.js
   ```
4. In github.dev: Source Control icon (left bar) → write a commit message → **Commit & Push**.

### 2. Connect Cloudflare Pages

1. dash.cloudflare.com → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**.
2. Authorise GitHub, pick the `pattern-studio` repo.
3. Build settings:
   - Framework preset: **Vite** (or None)
   - Build command: `npm run build`
   - Build output directory: `dist`
4. **Save and Deploy.** In ~2 minutes you get `https://pattern-studio-xyz.pages.dev`.

From now on: **every commit you push (even edits made directly on github.com or github.dev) auto-deploys**. Edit → commit → live in about a minute.

### 3. Optional: enable AI piece labeling

The "AI suggest piece types" button calls Claude via `/api/claude` (a Cloudflare Pages Function included in `functions/`). To activate it:

1. Get an API key at console.anthropic.com (usage is pay-per-call; a labeling call costs a fraction of a cent).
2. Cloudflare dashboard → your Pages project → **Settings → Variables and Secrets** → Add → type **Secret**, name `ANTHROPIC_API_KEY`, paste the key.
3. Redeploy (Deployments → Retry, or push any commit).

The key never reaches the browser. Without it, everything else works — the AI button just reports it's not configured.

### 4. Use it on your phone

Open the site on your phone → browser menu → **Add to Home Screen**. The photo button opens the rear camera directly. Note: data is stored per device (IndexedDB). Cloud sync across devices is a planned upgrade (Cloudflare D1 or Supabase behind the same `window.storage` adapter in `src/main.jsx`).

## Usage tips for accurate results

- Photograph from as directly above as possible; the A4 correction fixes perspective, but extreme angles cost resolution at the far side.
- The A4 sheet must lie **flat on the same surface** as the patterns.
- Auto-detect needs contrast: brown kraft patterns on a white/dark table are perfect; white on white will need manual tracing.
- Always spot-check one measurement per piece against the physical pattern at the Verify step.
- After printing, measure the 5 cm bar. If it isn't 5 cm, the print dialog rescaled — set "Actual size" / 100%.

## Data model (for future development)

- `pattern-index` — light list of all pieces (outline in cm, code, set, dims).
- `pattern:{id}` — full record (references a shared photo via `imageId`).
- `img:{id}` — one rectified photo per capture session, shared by its pieces.
- `marker:{id}` + `marker-list` — saved fabric layouts.
- `last-calibration` — A4 corner points for fixed-camera reuse.

Roadmap: bezier curve editing, seam-allowance offset generation, size grading, DXF export for cutters, cloud sync, AI garment composition from the library.

# Phase 4 Report — Thumbnails / Archive / API Explorer / History / Import-Export (v0.4.0)

Date: 2026-11-29. Status: **COMPLETE, verified against live services.**
Decision in force: **Option A** — author's proxy (`ytapi.apps.mattw.io`, key `foo1`).

## 1. What was implemented

### History — real SQLite (`electron/engine/history.ts`)
- sql.js (WebAssembly SQLite, no native build — the same code runs in dev and
  in the packaged Windows app). Database file: `userData/history.sqlite`,
  persisted after every write.
- Every lookup is recorded fire-and-forget (a history failure can never break
  a lookup): kind (video / channel / playlist / bulk / search), input, title,
  timestamp, meta counts.
- IPC: `historyList` (text search, limit 200), `historyDelete`,
  `historyClear`, `historyStats` (videos/channels/playlists/entries — bulk and
  search rows contribute their meta counts).
- History page: search, per-entry delete, clear-all with two-click confirm,
  click-to-reopen (single lookups re-run on their module page; bulk rows
  prefill the Bulk textarea; search rows open the Search page).
- Dashboard now shows **real** stats from history plus the 5 most recent entries.

### Import / Export (`electron/engine/exporter.ts`, JSZip)
- Export mirrors the original Bulk ZIP layout: `videos.json`,
  `channels.json`, `playlists.json`, `unavailable.json`, one CSV per
  non-empty table, plus a `.zip` holding the same files. Lands in the
  configured export directory (Settings → Export directory, default
  `Documents/MW Metadata Desktop`), in a timestamped folder.
- `ExportBar` component added to Video / Channel / Playlist / Bulk / Search
  pages (single pages also attach the raw response as `video.json` etc.).
- Import: file picker (`.zip` / `.json` / `.txt` / `.csv`) → the inputs it
  contains are loaded into the Bulk textarea. ZIP import reads the exported
  JSON tables and rebuilds URLs from ids; plain text/CSV is one input per line.
- `revealFile` shows the saved file/folder in the OS file manager.

### Thumbnail Explorer (`ThumbnailsPage`)
- All 12 variants per video: the API set (maxres / standard / high / medium /
  default) plus the URL-pattern frames (0–3, hq1–hq3). Per variant: preview,
  Download (main-process fetch → `exportDir/thumbnails/`), Copy URL, Open,
  Google Lens link. Download-all button.
- Variants that fail to load are marked "Not available for this video" instead
  of showing a broken image.

### Archive Explorer (`ArchivePage`)
- Wayback Machine CDX, called directly from main (no CORS proxy needed):
  watch-page captures (200 found for the test video, earliest 2009-12-18) and
  thumbnail captures (66 found) with links to web.archive.org.
- Filmot: **deliberately not called.** The original's Filmot calls are
  hostname-gated to `localhost`/`mattw.io` and carry the author's hard-coded
  key, which must not ship. The page says so plainly and links to the video's
  Filmot page instead.

### API Explorer (`ApiExplorerPage`)
- Whitelisted endpoints only: `videos`, `channels`, `playlists`,
  `playlistItems`, `search`. Editable key/value parameter rows, quota-cost
  note per endpoint (search = 100 units), a 3 s guard between calls, raw
  response in the JSON viewer with in-JSON text search, and "Save response
  JSON" to the export folder. `key`/`quotaUser` are added by main and never
  shown.

### Supporting changes
- `scripts/copy-sql-wasm.mjs` copies the sql.js wasm next to the compiled
  output (dev); `electron-builder.yml` gains `extraResources` for the same
  file (packaged app).
- `shared/mwApi.ts` / `preload.ts` / `ipc.ts`: 13 new bridge calls.
- `UrlInput` accepts an `initialValue` (used when reopening from History).
- `RawJson` accepts an optional `filter` (used by the API Explorer search).

## 2. Files created / modified
- `electron/engine/{history,exporter,archive}.ts` — new.
- `scripts/copy-sql-wasm.mjs` — new.
- `shared/mwApi.ts`, `electron/preload.ts`, `electron/ipc.ts` — Phase 4 IPC.
- `src/components/ExportBar.tsx` — new; `src/components/RawJson.tsx`,
  `src/components/UrlInput.tsx` — extended.
- `src/pages/{Thumbnails,Archive,ApiExplorer,History}Page.tsx` — rewired from
  placeholders to live pages; `src/pages/DashboardPage.tsx` — real stats;
  `src/pages/{Video,Channel,Playlist,Bulk,Search}Page.tsx` — export buttons,
  Bulk import, History reopen.
- `src/lib/store.ts` — `lookupPrefill` (History → module page handoff).
- `package.json` — version 0.4.0; new deps `sql.js`, `jszip`, `@types/sql.js`;
  `build:electron` now runs `copy-sql-wasm`.
- `electron-builder.yml` — `extraResources` for `sql-wasm.wasm`.
- `README.md` — status updated to Phase 4 complete.

## 3. Tests run
- `npm run typecheck` — pass. `npm run build` — pass (wasm copied to
  `dist-electron/sql-wasm.wasm`).
- **Live smoke test** (production build, Xvfb, CDP, real services):
  - Lookup `dQw4w9WgXcQ` → found; `historyList` returned the row
    (video / "Rick Astley - Never Gonna Give You Up…");
    `historyStats` → `{videos: 1, channels: 0, playlists: 0, entries: 1}`.
  - Export → folder + ZIP with 6 files (`videos.json` 11,186 B,
    `videos.csv` 755 B, `video.json` 11,593 B, empty channels/playlists/
    unavailable tables). `unzip -l` verified the ZIP contents.
  - Import round-trip (compiled exporter, run inside real Electron):
    the exported ZIP → `{lines: ["https://youtu.be/dQw4w9WgXcQ"], count: 1}`.
  - API Explorer `videos.list` → `id: dQw4w9WgXcQ`, correct title, cost 1.
  - Wayback → **266 captures** (200 watch-page + 66 thumbnail), earliest
    2009-12-18.
  - Thumbnail variants → 12 keys
    (`maxres,standard,high,medium,default,0,1,2,3,hq1,hq2,hq3`).
  - Thumbnail download → saved `dQw4w9WgXcQ-maxres.jpg` (65,324 B) via
    main-process fetch.
  - UI screenshots verified: History page (entry renders), Dashboard (real
    stats 1/0/0/1 + Recent history), Thumbnails page (12 cards, correct URLs
    and labels — see §4 for the preview note).

## 4. Errors encountered and fixed
- **`__dirname is not defined` in history.ts**: the engine compiles to ESM,
  where `__dirname` doesn't exist. Fixed with `path.dirname(fileURLToPath
  (import.meta.url))`. This broke history on the first smoke run; re-tested
  green after the fix.
- **Wayback thumbnail captures returned 0**: a CDX prefix query over
  `i.ytimg.com/vi/<id>/*` returns nothing, while an exact-URL query for
  `i.ytimg.com/vi/<id>/hqdefault.jpg` returns real captures. Fixed by
  querying one exact CDX URL per known variant filename (12 parallel calls,
  `allSettled` so one failure can't hide the rest). Result: 66 captures.
- **Thumbnail download test used a wrong variant key** (`hqdefault`): the
  variant keys are `maxres`/`standard`/`high`/… — `hqdefault.jpg` is the URL
  behind the `high` variant. Test corrected; the app was right.
- **Import test harness**: the compiled exporter can't run under plain Node
  (the `electron` npm package doesn't export `app` in ESM). Verified instead
  inside a minimal real Electron app that imports the compiled module.

## 5. Known limitations / deferred
- **Thumbnail previews don't render inside this VM.** The VM routes traffic
  through an egress proxy; Chromium's renderer cannot load `i.ytimg.com`
  images here (verified: renderer `fetch` and `<img>` both fail even with
  `--no-proxy-server`, while the main-process download of the same URL
  succeeds and saved the 65 KB file). This is a VM networking artifact, not
  an app bug — on a normal Windows PC the previews load like in any browser.
  Phase 6 (clean-Windows verification) will confirm them there.
- Export folder on this Linux VM is `/home/hatch/MW Metadata Desktop`
  (`app.getPath('documents')` has no Documents folder here); on Windows it
  will be `Documents/MW Metadata Desktop` as configured.
- The Bulk import file picker is a native dialog — it can't be driven by the
  automated smoke test; the parsing itself is verified by the round-trip
  test above.
- ISO 639-2 three-letter language codes still fall back to raw codes
  (from Phase 3).

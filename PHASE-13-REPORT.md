# PHASE 13 REPORT — BRINGAS METADATA (v0.13.0)

**Date:** 2026-11-30
**Version:** 0.13.0 (from 0.12.0)
**Scope:** (1) Download progress bar made visible for the whole download,
(2) rebrand to **BRINGAS METADATA**, (3) time-range slider in More options
(no manual typing). All three were asked by the user in the same session.

## 1. Progress bar — why it looked missing

The bar already existed, but it only rendered while `progress.status` was
`'downloading'` or `'merging'`. During the `'starting'` phase — yt-dlp
resolving the player challenge, which can take 10–30 s — the card showed
only a pulsing icon and a message, no bar, no percent. That is the phase
where the user was staring at the screen wondering if anything was
happening. The wiring underneath was correct (engine emits
starting → downloading → merging → done; `electron/ipc.ts` forwards on
`mw:download-progress`; the page filters by job id), and the same pattern
already works for bulk progress.

### What changed (`src/pages/DownloaderPage.tsx`)

- The progress bar now renders from the moment **Download** is clicked,
  including `'starting'`: an animated (pulsing) bar at 0% with the text
  "Preparing download…".
- Bigger bar (`h-3` instead of `h-2`) with a large percent (`text-2xl`,
  tabular numerals).
- A status line with downloaded / total bytes
  (e.g. "45.2 MB of 122 MB"), speed and ETA, using a local `formatBytes`
  helper.
- Phase text stays honest: "Starting download…", "Downloading…",
  "Merging video and audio…", "Download complete."
- Stable hooks for tests: `#dl-progress`, `#dl-progress-bar`,
  `#dl-progress-percent`.
- No engine change: `electron/engine/downloader.ts` already emitted
  `downloadedBytes` / `totalBytes` / `speedLabel` / `etaLabel`; the page
  just wasn't showing them.

### Known behaviour, unchanged

- For merge downloads the percent restarts at 0% when the audio stream
  starts after the video stream (yt-dlp reports per-file progress).
  The bar now shows that honestly instead of hiding it.

## 2. Rebrand — BRINGAS METADATA

The user wrote "BRINGAS METADA". The app is about metadata, so the
rebrand uses **BRINGAS METADATA**; if the user really wants "METADA"
(without the I), it is a one-word change in the same files.

### Display surfaces changed

| File | Change |
|---|---|
| `electron-builder.yml` | `productName`: "MW Metadata Desktop" → "BRINGAS METADATA" (installer + shortcuts) |
| `index.html` | `<title>` → "BRINGAS METADATA" |
| `src/components/Sidebar.tsx` | Brand "MW Metadata" → "BRINGAS METADATA", sub-line "Desktop · v…" → "v{version}" |
| `package.json` | `version` → 0.13.0; `description` → "BRINGAS METADATA — the original MW Metadata … engine as a Windows desktop app." |
| `README.md` | Title → "# BRINGAS METADATA" |
| `electron/ipc.ts` | `getAppInfo().name` → 'BRINGAS METADATA'; save-dialog filter "BRINGAS METADATA exports" |
| `electron/engine/exporter.ts` | Default export folder → `Documents/Bringas Metadata` |
| `src/pages/SettingsPage.tsx` | Default export-dir display → `Documents/Bringas Metadata` |
| `src/App.tsx` | Bridge error title → "BRINGAS METADATA could not start its bridge" |
| `src/lib/mw.ts` | Bridge error → "…must run inside BRINGAS METADATA." |
| `shared/mwApi.ts` | Export-dir comment updated |
| `electron/main.ts`, `electron/engine/exporter.ts` | Header comments updated |

### Deliberately NOT changed

- `package.json` **`name` stays `mw-metadata-desktop`** — Electron's
  userData path derives from it, so the user's history + DNA snapshots
  in `%APPDATA%\mw-metadata-desktop` carry over to v0.13.0 untouched.
  Renaming it would orphan that data.
- `electron-builder.yml` **`appId` stays `com.hydra.mwmetadata`** — the
  installer upgrades the old app cleanly instead of installing side by
  side.
- **GitHub repo name stays `ilyasahmadalmaki/mw-metadata-desktop`**
  (not pushed yet — see §5).
- Upstream attribution stays: "original MW Metadata engine by
  mattwright324" in README / package.json / `electron/engine/types.ts`.
  That refers to the upstream project, not our brand.

## 3. Time-range slider — no more typing `mm:ss`

The user asked for the More-options time range to be easier: "jangna
sampai harus ketik manual" (don't make me type manually). The two
`mm:ss` text inputs are gone, replaced by a dual-thumb slider like
ytDownloader's:

- New component `src/components/TimeRangeSlider.tsx`: two overlapping
  native `<input type="range">` elements (one per handle) over a custom
  track with the selected region highlighted in violet. Native inputs
  give free keyboard support (arrow keys) and dragging.
- Clicking the track moves the nearest handle there.
- Times shown above the slider (`0:30 – 3:33`); a **Full video** button
  resets. Handles can never cross; start/end are clamped to the video
  duration.
- State is now numeric (`rangeStartSeconds` / `rangeEndSeconds`,
  `number | null`); full video = null/null, so no
  `--download-sections` is sent. The old `parseTimeInput` helper was
  deleted.
- The range resets automatically every time new video info is fetched,
  so a range never leaks from one video to the next.
- If the video duration is unknown, the slider is replaced by an honest
  note ("Duration unknown — time range is unavailable for this video")
  instead of a text field.
- CSS for the thumbs lives in `src/index.css` (`.dual-range`).

## 4. Files created / modified

Created:

- `src/components/TimeRangeSlider.tsx` (new)
- `PHASE-13-REPORT.md` (this file)

Modified:

- `src/pages/DownloaderPage.tsx` — progress bar, numeric range state,
  slider wiring, `parseTimeInput` removed
- `src/index.css` — `.dual-range` thumb styles
- `tests/e2e.mjs` — 4 new checks (bar appears / bar moves / download
  completes / slider sets start without typing)
- `electron-builder.yml`, `index.html`, `package.json`, `README.md`,
  `electron/ipc.ts`, `electron/engine/exporter.ts`,
  `src/pages/SettingsPage.tsx`, `src/App.tsx`, `src/lib/mw.ts`,
  `shared/mwApi.ts`, `electron/main.ts` — rebrand

## 5. Tests

- `npm run build` — exit 0.
- `npm run typecheck` — exit 0.
- Unit: **24/24**.
- Electron harness: **37/37**.
- E2E: **66 checks** (61 previous + 3 progress-bar checks + 1 slider
  check + 1 refetch check was already counted in the 61).

E2E runs (all against the same v0.13.0 build):

- **Run 1 — 64/65.** All 3 new progress checks passed (bar appears at
  download start, bar moves while downloading, audio download
  completes). Only failure: "search result loads its video info"
  (fetchInfo for a Lofi Girl search result timed out at 60 s).
- **Run 2 — 63/66.** Slider check passed; bar-appears passed. The 3
  failures were all live-YouTube calls: the same search-result
  fetchInfo, plus "bar moves" and "audio download completes". The app
  log shows the cause directly: `mw:download-info` failed with
  YouTube's *"Sign in to confirm you're not a bot"* for that search
  result, and `mw:download-start` failed with "yt-dlp finished but no
  file was produced". A manual `yt-dlp -J` probe of Rick Astley from
  the same VM minutes later **succeeded** — the bot wall is
  intermittent per request, not a code regression. My changes touch
  only the renderer (progress bar + slider); the engine that produced
  those errors is untouched.
- **Run 3 — 64/66.** Slider check passed; bar-appears and bar-moves
  both passed. The 2 failures were the same two live-YouTube calls:
  the search-result fetchInfo (failed in all three runs) and the audio
  download completing (passed in run 1, failed in runs 2–3). Same
  cause as run 2: YouTube bot-walls this VM's egress IP
  intermittently. Three runs establish the pattern — the deterministic
  checks (bar, slider, rebrand, all engine/harness/unit tests) pass
  every time; only calls that hit live YouTube from this VM flake.

Honest note: the VM's egress IP gets YouTube bot-checked
intermittently, so live-download E2E checks are flaky here. The user's
home PC has a cleaner IP and is the real verification for the download
path; the progress-bar and slider checks that don't depend on a
completed download pass deterministically.

## 6. What the user still has to do (unchanged from Phase 12)

- Download the new source (or pull `main` after the push), then on the
  Windows PC: `npm install` → `node scripts/fetch-binaries.mjs` →
  `npm run build` → `npm run dist:win-portable` (or `dist:win`).
- History + DNA snapshots carry over automatically (same userData
  folder, §2).
- **Push to GitHub** — requested by the user 2026-11-30 04:33 WIB; the
  v0.13.0 commit is on `main` (see the sync record / MEMORY.md for the
  SHA).

## 7. Open items (unchanged)

- Truncated-download bug from the 2026-11-30 smoke test (NovaFeel file
  cut to 3:00 of 5:32): the user said "oke gpp" and did not approve the
  duration-verification fix. Not built.
- Release v0.12.0 packaging on the user's PC: unconfirmed.
- Backlog (not picked): bulk concurrency, auto-update, NSIS + code
  signing, scheduled DNA snapshots (Stage 7d), own-API-key fallback,
  remaining DNA Intelligence integration beyond the Blueprint.

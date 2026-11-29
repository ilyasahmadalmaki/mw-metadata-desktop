# Phase 6 — Windows Installer + WIB Times (v0.6.0)

**Date:** 2026-11-29
**Status:** COMPLETE (with one honest limitation — see §5)
**Version:** 0.6.0 (was 0.5.0)

## What was implemented

### 1. Upload times converted to WIB (user request, 2026-11-29 19:12 WIB)

Every time the user sees in the app is now shown in WIB (Asia/Jakarta,
UTC+7, no daylight saving). YouTube's API returns UTC ISO strings; the raw
ISO is still what gets stored and exported — only the *display* converts.

- New shared helper `shared/format.ts`:
  - `formatWib(iso)` → `"25 Oct 2009, 13:57 WIB"`
  - `formatWibTime(iso)` → `"13:57 WIB"` (time-only lines)
  - Both return `null` for missing/invalid input; callers fall back to `—`.
  - Built on `Intl.DateTimeFormat` with `timeZone: 'Asia/Jakarta'`. The
    literal `" WIB"` is appended manually because `Intl` in English locales
    renders `GMT+7`, not `WIB`.
- Displays converted (7 spots):
  - Video page — `Published on 25 Oct 2009, 13:57 WIB` (was UTC string).
  - Channel page / Playlist page — `Created …` line.
  - Bulk + Search results table (`VideoTable`) — Published column now shows
    full date + time in WIB (was date-only, machine-local).
  - History page — entry timestamps.
  - Dashboard — "Last checked" (time-only) and recent-history timestamps.
- Deliberately NOT converted:
  - **Wayback capture times** stay in UTC (`"YYYY-MM-DD HH:MM:SS UTC"`).
    They are archival records from archive.org; changing their timezone
    would misrepresent the source data.
  - **Raw JSON views and JSON/CSV exports** keep the raw ISO strings
    (data fidelity — the user can convert them however they like).

### 2. App icon

- `build/icon.png` (512×512) + `build/icon.ico` (256/128/64/48/32/16):
  violet rounded square + white play triangle, matching the sidebar brand.
- Wired into `electron-builder.yml` (`icon: build/icon`,
  `win.icon: build/icon.ico`).

### 3. Content-Security-Policy restored

- `index.html` now carries a CSP meta tag:
  `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline';
  img-src 'self' https: data:; connect-src https:; font-src 'self' data:;
  object-src 'none'; base-uri 'self';`
- The Phase 2 attempt broke loading on `file://`; this one was **verified
  live**: the production build mounts, the bridge works, and a lookup
  succeeds with the CSP in place.

### 4. Windows executable built

- **Deliverable: `release/MW Metadata Desktop 0.6.0.exe` — 117,576,949 bytes
  (~112 MB), single self-contained portable .exe (x64).** Double-click to
  run; no installation, no admin rights, no shortcut — it extracts to a
  temp folder on launch. Settings/history live in the user's
  `%APPDATA%\MW Metadata Desktop` folder as usual.
- Verified structurally (not just "the build exited 0"):
  - Starts with the `MZ` header; contains a valid 7z payload at offset
    66,395 (117,510,554 bytes, LZMA2, `7zz t` test passes, 74 files,
    442 MB uncompressed).
  - Payload contains the full Electron runtime (`MW Metadata Desktop.exe`,
    250 MB), `resources/app.asar` (67 MB) and `resources/sql-wasm.wasm`
    (the SQLite WASM blob — history works in the packaged app).
  - `app.asar` contents checked: `dist/` (renderer bundle + `index.html`
    with CSP), `dist-electron/` (main, preload.cjs, all engine modules),
    `package.json`, and only production `node_modules`
    (react, react-dom, lucide-react, zustand, jszip, sql.js).
  - **No dev dependencies leaked** (no electron/vite/typescript/tailwind),
    **no test files**, and **no copy of the original `youtube-metadata`
    source** in the package.
- New npm script: `npm run dist:win-portable`
  (`electron-builder --win portable --x64`).

## Files created / modified

| File | Change |
|---|---|
| `shared/format.ts` | **New.** `formatWib` / `formatWibTime` helpers. |
| `src/pages/VideoPage.tsx` | `formatPublished` now uses `formatWib`. |
| `src/pages/ChannelPage.tsx` | `Created …` uses `formatWib`. |
| `src/pages/PlaylistPage.tsx` | `Created …` uses `formatWib`. |
| `src/components/VideoTable.tsx` | Published column uses `formatWib` (full date+time). |
| `src/pages/HistoryPage.tsx` | Entry timestamps use `formatWib`. |
| `src/pages/DashboardPage.tsx` | "Last checked" uses `formatWibTime`; recent history uses `formatWib`. |
| `build/icon.png`, `build/icon.ico` | **New.** App icon, 512px + .ico ladder. |
| `public/icon.png` | Copy of the icon for the web favicon slot. |
| `index.html` | CSP meta tag added. |
| `electron-builder.yml` | Icon paths added (`icon`, `win.icon`, `buildResources`). |
| `package.json` | Version 0.5.0 → 0.6.0; `build:electron` compiles `shared/format.ts`; new `dist:win-portable` script. |
| `tests/unit.test.mjs` | 1 new test: `formatWib` conversions (incl. day rollover) + null/invalid handling. |
| `tests/e2e.mjs` | 1 new check: Video page shows `25 Oct 2009, 13:57 WIB` after a real lookup. |
| `release/MW Metadata Desktop 0.6.0.exe` | **New.** The deliverable. |
| `release/win-unpacked/` | Unpacked Windows app (kept for inspection / folder-run fallback). |

## Tests run

- `npm run typecheck` — PASS.
- `npm run build` — PASS (renderer + Electron, CSP included).
- Unit suite — **9/9 PASS** (was 8/8; new `formatWib` test included).
- E2E suite — **27/27 PASS** (was 26/26; new WIB check included, plus a
  live CSP smoke test: bridge present, sidebar mounts, lookup works).
- Electron harness (`test:electron`, 24 tests) was **not re-run** this phase:
  the engine code was untouched — only display formatting and packaging
  changed — and the harness exercises the engine, not the renderer.
  (Re-running it is a one-command job if you want it: `npm run test`.)

## Errors and unresolved dependencies

### NSIS installer could NOT be built on this Linux VM — Wine is missing

- `npm run dist:win` (NSIS target) fails at the final assembly step:
  `wine process failed ENOENT` / `spawn wine ENOENT`. electron-builder
  needs Wine to run `makensis` (the NSIS compiler is a Windows binary),
  and Wine is not installed here.
- The failed NSIS run still wrote a 199 KB `.exe` — **that file was only
  the NSIS stub with no payload inside** (verified: no 7z signature in it).
  It was deleted so it can never be mistaken for a working installer.
- Attempted fix: installing Wine (`wine64` + `wine32`, i386 multiarch)
  via apt. Abandoned after ~7 minutes stuck on `apt-get update` with no
  progress (the VM's egress path is very slow for apt), and the install
  itself would have been ~1 GB. The Wine route is not closed forever —
  it just isn't worth it here when the portable target works.
- **What this means:** the delivered `.exe` is the **portable** build, not
  a classic installer. Same app, same features — it just doesn't create
  Start Menu/Desktop shortcuts or an uninstaller entry. If you want the
  classic installer with shortcuts, build it on your Windows PC:
  `npm run dist:win` (Node + npm, then run that command in the project
  folder; no Wine needed on Windows). The `nsis` config in
  `electron-builder.yml` is unchanged and ready for that.

### Other notes

- The app is **not code-signed**. Windows SmartScreen will likely show
  "Windows protected your PC" on first run — click "More info" → "Run
  anyway". Signing needs a paid certificate; not part of this phase.
- `builder-debug.yml` and the orphan NSIS `.7z` from the failed build
  were deleted from `release/`.

## What still needs a real Windows PC (not verifiable from this VM)

- Install/first-launch smoke test of the portable `.exe` (double-click,
  app opens, proxy status shows online).
- Thumbnail previews rendering (they were blocked by this VM's egress
  proxy; downloads worked — on a normal PC the previews should load like
  any browser image).
- A private-video lookup (needs one of your own private video IDs; the
  API returns empty items for private videos exactly like nonexistent
  ones — the app shows "not found" for both, by design of the original).
- Proxy-down behaviour end to end (the proxy stayed up all day; the
  error mapping is unit-tested and the topbar has an offline state).

## Smoke-test steps on your PC

1. Download `MW Metadata Desktop 0.6.0.exe` and double-click it.
   (If SmartScreen appears: More info → Run anyway.)
2. Dashboard should show the proxy as online.
3. Video Scraper → paste `https://youtu.be/dQw4w9WgXcQ` → the page
   should show "Published on 25 Oct 2009, 13:57 WIB".
4. Thumbnails page → same video → 12 variants; images should preview.
5. History → the lookup should be listed with a WIB timestamp.

# Phase 12 Report — YouTube Downloader (v0.12.0)

**Date:** 2026-11-30
**Status:** COMPLETE. Build exit 0, typecheck exit 0, unit 24/24, Electron
harness 37/37, E2E 61/61 (up from 54/54 in Phase 11), zero console
errors. No regressions.
**This is Upgrade Phase 12** — the new Downloader module the user
approved on 2026-11-30, modeled on the ytDownloader UI screenshots
they sent (Video/Audio tabs, format picker with sizes, time-range
slider, subtitles toggle, output format, custom yt-dlp options field).

## What was built

### 1. Bundled binaries (the big decision, already approved)

The user chose "bundle in the installer" over downloading at runtime.
Three Windows binaries ship in the installer via electron-builder
`extraResources` (`bin/win` → `resources/bin/win`):

| File | Version | License | Size |
|---|---|---|---|
| `yt-dlp.exe` | yt-dlp 2026.11.23 | The Unlicense | 23,627,865 B |
| `node.exe` | Node.js v22.23.5 LTS, portable | MIT | 87,077,704 B |
| `ffmpeg.exe` | FFmpeg 9.1 essentials (gyan.dev) | LGPL | 110,590,976 B |

**Combined: ~221 MB on top of the app itself.** The installer will be
much bigger than v0.11.0 — this is the accepted cost of bundling.

**The binaries are NOT in the repo.** `ffmpeg.exe` alone exceeds
GitHub's 100 MB single-file limit, so they cannot be pushed. Instead:
`node scripts/fetch-binaries.mjs` downloads the pinned versions above,
verifies each `.exe` starts with the MZ header (a real PE binary), and
places them in `bin/win/`. `bin/README.md` documents this. The user
must run the script once on their Windows PC before building the
installer. `bin/linux/yt-dlp` (same yt-dlp release) is the Linux binary
the automated tests use on this VM; it is not shipped in the installer.

**Why Node is bundled:** yt-dlp cannot solve YouTube's player
challenge without a JavaScript runtime — without
`--js-runtime node:<path>`, info checks AND downloads both fail
(lesson from ytDownloader / Bringas Cut v2.19). The bundled `node.exe`
guarantees a runtime exists on the user's PC. Node discovery order:
bundled `node.exe` → `node` on PATH → `%ProgramFiles%\nodejs` →
ytDownloader's own Node if that app is installed.

### 2. Downloader engine — `electron/engine/downloader.ts` + `downloaderFormats.ts`

Main-process only; the renderer sees typed results through IPC.
Downloads go through yt-dlp directly — nothing touches the YouTube
Data API or the author's proxy, so no proxy quota is used.

- **`getVideoInfo(url)`** — `yt-dlp -J --no-playlist` with
  `--js-runtime` and `--ffmpeg-location` always passed. Returns title,
  uploader, duration, views, thumbnail, and the picker's format lists.
- **`parseFormats(info)`** (pure, unit-tested against a captured
  `-J` fixture of Rick Astley) — YouTube serves **no combined AV
  formats** for most videos any more, so every video entry is a merge
  pair: one entry per height, the best mp4 video-only stream by
  bitrate, merged with the best audio (m4a 140). Labels carry the
  estimated total size (`1080p MP4 (AVC) — ~122 MB`), estimated from
  `filesize` or `tbr × duration` when the size is missing. A "Best
  quality (merged video + audio)" entry (`bv*+ba/b`) sits on top.
  Audio entries are every audio-only format, best bitrate first
  (`130 kbps M4A (AAC) — ~3.3 MB`).
- **`searchVideos(query)`** — in-app search via yt-dlp `ytsearch`
  (no API quota), with `--flat-playlist`: the flat list stays readable
  while full per-video extraction trips YouTube's "Sign in to confirm
  you're not a bot" wall (observed live in the first harness run).
  Flat entries carry id/title/uploader/thumbnails but no duration or
  view count — those load when a result is opened.
- **`startDownload(jobId, url, options)`** — spawns yt-dlp with an
  argument array (`shell: false`), `--format <selector>`,
  `--merge-output-format mp4` for video, `--remux-video` for the
  output-format choice, `--download-sections` for the time range,
  `--write-subs --sub-langs` for subtitles, then the validated custom
  options. Output template `%(title)s [%(id)s].%(ext)s` in the system
  Downloads folder — the folder is fixed and cannot be redirected.
  Progress is parsed from yt-dlp's stdout and forwarded over IPC
  (`mw:download-progress`): percent, total bytes, speed, ETA,
  merging state, final path. **One real bug found and fixed:**
  yt-dlp writes progress with `\r` (in-place updates), not `\n` —
  splitting on `\n` alone swallowed every progress line until the
  download finished.
- **`cancelDownload(jobId)`** — SIGTERM, then SIGKILL after 2 s;
  leftover `.part` files for the video are removed best-effort.
- **Custom-options denylist** (`BLOCKED_OPTIONS`): `--exec*`,
  `--cookies*`, `--username`/`--password`, `--config-location`,
  `--batch-file`, `--output`, `--paths`, `--ffmpeg-location`,
  `--js-runtime`, `--format`, `--simulate`, `--skip-download`,
  `--dump-json`, and the short forms `-o`/`-f`/`-a`/`-u`/`-p`.
  The format is always chosen through the picker, never through text.
  The field's placeholder is `--sponsorblock-remove all`, as in the
  user's screenshot.

Types live in `downloaderFormats.ts` (pure, no Electron import, so the
unit suite can test it under plain Node) and are re-exported by
`downloader.ts`. The engine resolves binaries via
`process.resourcesPath` when packaged, the project `bin/` folder in
dev, and — following the same pattern as `history.ts` for sql-wasm —
the module's own directory as a fallback, because the Electron test
runner's `app.getAppPath()` points at the runner, not the project.

### 3. Downloader page — `src/pages/DownloaderPage.tsx`

New sidebar module **Downloader** (icon: lucide `Download`,
phase "Phase 12"), modeled on the user's screenshots:

- URL input + **Fetch info** button; below it, in-app search
  ("no API quota — search runs through yt-dlp") with a clickable
  results list (title, uploader, duration).
- Video card: thumbnail, title, uploader, duration, views.
- **Video / Audio tabs**, format `<select>` with sizes, **Download**
  button, **Cancel** while running, **Reveal file** when done.
- **More options** panel: time-range start/end (`mm:ss`), Subtitles
  toggle + language (en/id/auto), Output format (Auto/MP4/WebM/MKV —
  video only), custom yt-dlp options field.
- Progress card: bar, percent, speed, ETA, final path or error.
- Footer note: bundled versions, single-video-only, Downloads folder.

Wiring: `mw:download-info`, `mw:download-search`,
`mw:download-start`, `mw:download-cancel` handlers in
`electron/ipc.ts`, exposed through `electron/preload.ts`, declared in
`shared/mwApi.ts` (`ModuleId` gains `'downloader'`).

## Files changed

| File | Change |
|---|---|
| `electron/engine/downloader.ts` | NEW — process engine (560 lines) |
| `electron/engine/downloaderFormats.ts` | NEW — pure parsing/validation (421 lines) |
| `electron/ipc.ts` | 4 download handlers + progress forwarding |
| `electron/preload.ts` | `downloadInfo/Search/Start/Cancel`, `onDownloadProgress` |
| `shared/mwApi.ts` | `ModuleId` += `'downloader'`; downloader types + `MwApi` methods |
| `src/lib/modules.ts` | Downloader entry (after Search Explorer) |
| `src/components/Sidebar.tsx` | `Download` icon |
| `src/App.tsx` | DownloaderPage route |
| `src/pages/DownloaderPage.tsx` | NEW — the page (580 lines) |
| `electron-builder.yml` | `extraResources`: `bin/win` → `bin/win` |
| `scripts/fetch-binaries.mjs` | NEW — fetch + verify the 3 pinned binaries |
| `bin/README.md` | NEW — why binaries are fetched, not committed |
| `package.json` | Version 0.11.0 → 0.12.0; `fetch-binaries` script |
| `tests/fixtures/rick-astley-j.json` | NEW — captured `-J` output for the parser tests |
| `tests/unit.test.mjs` | 4 new downloader tests |
| `tests/electron-runner/main.js` | 5 new downloader tests (incl. a real download + cancel) |
| `tests/e2e.mjs` | 7 new checks (info, formats, tabs, more options, search) |

`bin/win/` (yt-dlp.exe, node.exe, ffmpeg.exe) and `bin/linux/yt-dlp`
exist on disk here but are intentionally excluded from the GitHub push
(binaries cannot go through the connector, and `ffmpeg.exe` exceeds
GitHub's file limit).

## Tests

- **Unit: 24/24** (was 20/20). The 4 new tests use the captured
  Rick Astley `-J` fixture: parser output (best entry, heights
  tallest-first, 1080p AVC, merge selectors, audio sorted by
  bitrate), empty-input safety, the custom-options denylist
  (16 blocked forms), byte formatting + progress-line parsing.
- **Electron harness: 37/37** (was 32/32). The 5 new tests run the
  real Linux yt-dlp: binaries resolve; `getVideoInfo` on Rick Astley
  (title, 213 s, ≥5 video / ≥3 audio formats, 1080p present); a
  non-YouTube URL is rejected without spawning yt-dlp; `searchVideos`
  returns entries; and a real 1080p download is started, observed
  downloading, then cancelled (promise rejects `cancelled`, `.part`
  cleanup runs).
- **E2E: 61/61** (was 54/54), zero console errors. The 7 new checks:
  page renders, Fetch info loads the title, format picker lists ≥5
  video formats, Audio tab lists kbps formats, More options reveals
  the custom field, in-app search returns results, opening a result
  loads its info.
- **Failures found and fixed during the run (all test-side or
  engine-real, all green now):**
  1. First harness run: 4 downloader tests failed with
     "binaries missing" — the test runner's `app.getAppPath()` points
     at the runner directory. Fixed with the module-directory fallback
     (same pattern as `history.ts`).
  2. Second harness run: 2 failed — (a) `searchVideos` hit YouTube's
     bot-check wall on full per-video extraction → switched to
     `--flat-playlist`; (b) the cancel test saw no downloading progress
     → the `\r` progress-line bug above (a real engine bug, fixed in
     `downloader.ts`), plus the test now waits for a downloading event
     instead of a fixed sleep.
  3. First E2E run: 59/61 — the search check ran with no wait after
     clicking. Fixed with a poll loop. Second run: still 59/61 — the
     real cause was `clickBtn('Search')` hitting the sidebar's
     "Search Explorer" button first and navigating away. Fixed with
     exact match (`clickBtn('Search', true)`). Third run: 61/61.

## What is NOT verified here (honest limits)

- **The Windows download path itself.** The VM is Linux: the real
  download + cancel + merge ran here through the Linux yt-dlp and
  the system ffmpeg, and the Windows `.exe` files were verified only
  as real PE binaries (MZ header + sizes). The bundled
  `yt-dlp.exe`/`ffmpeg.exe`/`node.exe` running together on a real
  Windows PC can only be verified by the user's smoke test after
  they build the installer.
- **In-app search results carry no duration or view count** (flat
  list). They load when a result is opened.
- **YouTube's bot wall is intermittent.** Full video info worked
  from this VM throughout the run, and flat search worked after the
  fix, but YouTube may challenge datacenter IPs at other times. If
  info or search starts failing with "Sign in to confirm you're not
  a bot", the documented next step is cookie support (`--cookies` /
  `--cookies-from-browser`) as an opt-in — deliberately NOT built
  now, because it touches the user's browser credentials.
- Thumbnail previews in the app are subject to the known VM
  limitation (egress proxy blocks `i.ytimg.com` in the renderer);
  they are expected to render on a normal Windows PC.

## Next steps (need the user's word)

1. **Fetch binaries + build on the user's Windows PC:**
   `node scripts/fetch-binaries.mjs`, then `npm run build` and
   `npm run dist:win-portable` (or NSIS). Smoke-test a real download
   (the bundled `.exe` path is Windows-only and unverified here).
2. **Push v0.12.0 source to GitHub** (`main`) — text files via the
   GitHub connector, same procedure as v0.10.0. This push also
   carries the v0.11.0 changes, which were never pushed.
3. **Release v0.12.0** — the user builds the exe on their Windows PC
   and publishes it, as with v0.10.0, unless they ask otherwise.

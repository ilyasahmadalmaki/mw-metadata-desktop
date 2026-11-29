# Phase 2 Report — Desktop Foundation (v0.2.0)

Date: 2026-11-29. Status: **COMPLETE, verified by a live launch smoke test.**
Decision in force: **Option A** — author's proxy (`ytapi.apps.mattw.io`, key `foo1`), no
personal API key. Proxy re-verified live during this phase (online, ~700–1,100 ms).

## 1. What was implemented

- **Electron 45 + React 19 + Vite 8 + TypeScript 7** app scaffold, from the official
  `create-vite react-ts` template (no hand-rolled config guesses).
- **Secure main process** (`electron/main.ts`, `electron/ipc.ts`):
  `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, frameless
  window (1,280×800, min 1,024×640) with IPC-driven minimize/maximize/close.
- **Preload bridge** (`electron/preload.ts` → bundled `dist-electron/electron/preload.cjs`):
  the only code that crosses the boundary. Exposes a typed `window.mw` API via
  `contextBridge` and nothing else — no Node, fs, network, or raw `ipcRenderer`
  reaches the renderer.
- **Shared IPC contract** (`shared/mwApi.ts`): one typed definition used by main,
  preload, and renderer. Phase 2 surface: `ping`, `getInfo`,
  `checkServiceStatus`, `getSettings`/`saveSettings`, window controls,
  `onMaximizeChanged`.
- **Real service-status probe** (main process): a live `videos.list` call through
  the author's proxy with an 8 s timeout. Shown in the topbar pill and the
  sidebar footer, refreshed on demand and every 60 s.
- **Real settings persistence**: JSON in the OS userData dir
  (`settings.json`), via IPC. Theme, export directory, bulk concurrency (1–5,
  clamped), proxy base URL (read-only, Option A).
- **App shell**: left sidebar with all 11 modules (Dashboard, Video, Channel,
  Playlist, Bulk, Search, Thumbnail, Archive, API, History, Settings), topbar
  with module title, live proxy pill, theme toggle, and window controls.
- **Dark theme first** (charcoal `#0b0b0e`, violet `#8b5cf6` accent, subtle
  borders, no glassmorphism/neon), light theme available and persisted.
- **All 11 module pages** built with real layouts and honest empty states:
  no fake data, no fake fetching. Video/Channel/Playlist pages accept a URL and
  explain fetching starts in Phase 3; Bulk has queue/progress UI; Search shows
  its filter row; Settings is fully functional.
- **Resilience**: if the bridge is missing, the app shows a readable error
  screen instead of a blank window.
- **electron-builder draft** (`electron-builder.yml`, Windows x64 NSIS) — packaging
  itself is verified in Phase 6, not here.

## 2. Files created / modified

| File | What it is |
|---|---|
| `package.json` | App metadata, scripts (`dev`, `build`, `build:electron`, `typecheck`, `pack`, `dist:win`) |
| `vite.config.ts` | React + Tailwind plugins, base `./`, port 5173 |
| `tsconfig.json`, `tsconfig.app.json`, `tsconfig.node.json` | Scaffold configs (unchanged) |
| `tsconfig.electron.json` | Electron typecheck config (NodeNext ESM) |
| `electron/main.ts` | Window, security flags, dev/prod loading |
| `electron/ipc.ts` | IPC handlers, proxy probe, settings store, window controls |
| `electron/preload.ts` | contextBridge `window.mw` (bundled to CJS by esbuild) |
| `shared/mwApi.ts` | Shared typed IPC contract |
| `src/main.tsx`, `src/App.tsx` | Entry, theme/boot logic, page routing, bridge-error screen |
| `src/index.css` | Tailwind v4, class-based dark mode, custom tokens, scrollbars, drag regions |
| `src/lib/store.ts`, `src/lib/modules.ts`, `src/lib/mw.ts` | Zustand store, module metadata, typed bridge accessor |
| `src/components/Sidebar.tsx`, `Topbar.tsx`, `ModuleShell.tsx`, `EmptyState.tsx`, `UrlInput.tsx` | Shell UI |
| `src/pages/*.tsx` (11 files) | Dashboard, Video, Channel, Playlist, Bulk, Search, Thumbnails, Archive, API Explorer, History, Settings |
| `scripts/strip-crossorigin.mjs` | Post-build fix (see §3) |
| `electron-builder.yml` | Packaging draft (Phase 6) |
| `PHASE-1-AUDIT.md` | Decision recorded (Option A, proxy verified live) |
| `README.md` | Setup / run / build instructions |

Original engine untouched: `youtube-metadata-original/` (clone at commit `5b472aa`)
was **not** moved, executed, or modified.

## 3. Errors encountered and fixed

1. **Lucide `Youtube` icon no longer exists** in lucide-react 1.84 (brand icons
   removed). Replaced with a `Play` mark in the brand tile.
2. **TypeScript 7 removed `moduleResolution: "node"`** (node10). Electron config
   moved to `module`/`moduleResolution: "nodenext"` (ESM main process).
3. **Blank window, no exception (Vite `crossorigin`)**: Vite emits
   `crossorigin` on the entry script and stylesheet; Chromium fetches those
   with CORS mode, which fails for `file://` URLs, so the renderer never
   mounted. Fixed by `scripts/strip-crossorigin.mjs` in the build chain.
4. **Preload failed as ESM** ("Cannot use import statement outside a module"):
   Electron loads preload scripts as CommonJS. Fix: preload is bundled to
   `preload.cjs` by esbuild (`--format=cjs --external:electron`); main now
   loads `preload.cjs`. An earlier `.mjs` rename attempt did not work either.
5. **App unmounted on a missing bridge**: `mw()` calls in `App.tsx` sat
   outside the try/catch. All bridge access is now guarded and renders an
   error screen instead of a blank window.
6. **Settings export-path placeholder** mixed a Windows separator into a Linux
   path. Separator now follows `appInfo.platform`.

## 4. Tests run

- `npm run typecheck` — **pass** (renderer + electron, zero errors).
- `npm run build` — **pass**: Vite 2,204 modules, `dist/` + `dist-electron/`
  emitted (renderer JS 261 kB, gzip 79 kB).
- **Live launch smoke test** (production build, Xvfb, Chrome DevTools Protocol):
  - Window opens, React mounts, zero console errors/exceptions.
  - `window.mw` bridge present; `ping` resolves.
  - Proxy status **online · 1,063 ms** (first run) and **739 ms** (second run).
  - Navigation verified by scripted clicks: Dashboard → Settings → Video Scraper.
  - Theme toggle verified: dark → light → dark; persisted settings read back
    (`theme: dark`, `bulkConcurrency: 2`, proxy URL correct).
  - Screenshots inspected: Dashboard, Settings, Video Scraper all render as
    designed (dark charcoal, violet accent, 11-item sidebar).

## 5. Known limitations / deferred

- **No CSP meta tag yet.** The first CSP (`script-src 'self'`) blocked the
  bundle on `file://` and was removed. Hardening returns in Phase 6 with a
  policy tested against the production build.
- **No app icon** yet (`build/icon.ico` missing); electron-builder will use the
  default until one is supplied.
- **Packaging not run** (`electron-builder --win` is a Phase 6 step; this VM is
  Linux and the target is Windows x64).
- **Dev flow** (`npm run dev`) is wired but the smoke test used the production
  build; verify dev mode on the Windows machine.
- **Test launch used `--no-sandbox`** only because this VM runs as root. The
  shipped app keeps `sandbox: true` in the window; the flag is not part of the
  app.
- `npm run build` emits `dist/` and `dist-electron/` (gitignored). Run
  `npx electron .` after a build to launch the production app locally.

## 6. Next — Phase 3 (not started, needs approval)

Engine integration: port the pure logic (`shared.js` input parsing,
`translators.js` lookups, `youtube-api-v3.js` call shape) into TypeScript
adapters, run all network calls from main behind IPC, implement
Video/Channel/Playlist/Bulk/Search end-to-end against the author's proxy with
the original 600 ms pacing and 50-ID batching, and test against real videos
(valid, invalid, private, unavailable).

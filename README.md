# MW Metadata Desktop

A modern Windows desktop app built on the original **MW Metadata** engine by
mattwright324 (`youtube-metadata`, MIT © 2020 Matthew Wright). The original
project is a web front-end for the YouTube Data API v3; this app keeps its
engine behavior and replaces the web interface with an Electron + React
desktop shell.

**Phase 10 (DNA Evolution Tracker — Stage 7c: tracker UI) is complete
(v0.10.0): the DNA Evolution Tracker module is now in the sidebar —
channel picker, snapshot timeline with detected events, compare picker,
Before/After dashboard (stats, keyword movement, category + weekday
bars, thumbnail contact sheet), and the 12-section report view with
copy-per-section and JSON export (unit 17/17, harness 31/31, E2E 46/46).**
Phase 2 is now complete end-to-end (snapshot → compare → tracker UI).
Phase 3 (DNA Intelligence + Blueprint integration) is the remaining
track. The classic NSIS installer could not be assembled on this Linux
VM (Wine missing); the portable `.exe` is the deliverable instead — same
app, no install step. Build the NSIS installer on a Windows PC with
`npm run dist:win`.

## Decisions

- **API access — Option A:** the app uses the author's proxy
  (`https://ytapi.apps.mattw.io/v3/`, key `foo1`). No personal YouTube API key
  is required. The app shows live proxy status in the topbar and degrades
  gracefully when the proxy is down. See `PHASE-1-AUDIT.md` §6.
- **Original engine is read-only reference** in `youtube-metadata-original/`
  (commit `5b472aa`). It is never executed, modified, or copied into the app;
  pure logic is ported into TypeScript adapters (Phase 3).

## Stack

Electron 45 · React 19 · Vite 8 · TypeScript 7 · Tailwind CSS 4 · Zustand ·
lucide-react · electron-builder (Windows x64 NSIS, Phase 6)

Security: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`,
all renderer↔main traffic through a typed preload bridge (`window.mw`).

## Run

```bash
npm install
npm run dev        # Vite + Electron (dev mode, MW_DEV=1)
npm run build      # typecheck + Vite build + electron build
npx electron .     # launch the production build
npm run typecheck  # renderer + electron typecheck
```

## Layout

```text
electron/            main process (window, IPC, proxy probe, settings store)
  preload.ts         contextBridge — bundled to CJS by esbuild (see build:electron)
shared/              typed IPC contract (single source of truth)
src/                 React renderer (shell, 11 module pages, Zustand store)
scripts/             post-build fixes (strip crossorigin for file:// loading)
youtube-metadata-original/   original repo, read-only reference
PHASE-1-AUDIT.md     architecture audit + decisions
PHASE-2-REPORT.md    what Phase 2 built, errors fixed, tests run
```

## Build notes (learned the hard way)

- Vite emits `crossorigin` on the entry script/stylesheet; Chromium refuses
  those over `file://`, so `scripts/strip-crossorigin.mjs` runs after every
  Vite build.
- Electron loads preload scripts as CommonJS — the preload is bundled to
  `preload.cjs` with esbuild. Never compile it to ESM.
- TypeScript 7 removed `moduleResolution: "node"`; the Electron side uses
  `nodenext` (ESM main process).

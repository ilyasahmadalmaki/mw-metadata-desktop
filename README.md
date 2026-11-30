# BRINGAS METADATA

A Windows desktop app for YouTube metadata — video, channel, playlist, bulk, search, DNA Evolution Tracker, and a YouTube Downloader. Built on the original [MW Metadata](https://github.com/mattwright324/youtube-metadata) engine (MIT © 2020 Matthew Wright).

No personal YouTube API key needed — it uses the author's proxy (`ytapi.apps.mattw.io`).

## Install (Windows)

Requirements: [Node.js 20+](https://nodejs.org/) (includes npm).

```powershell
# 1. Download this repo (Code → Download ZIP) and extract it
# 2. In PowerShell, inside the folder:
npm install-scripts approve esbuild electron-winstaller   # npm 11+ blocks install scripts by default
npm ci
node scripts/fetch-binaries.mjs   # downloads yt-dlp, ffmpeg, Node (~221 MB)
npm run build
npm run dist:win-portable         # portable .exe in release/
# or: npm run dist:win            # NSIS installer in release/
```

Run without packaging: `npx electron .` after `npm run build`.

## Notes

- Your data (history, DNA snapshots) lives in `%APPDATA%\mw-metadata-desktop` and carries over between versions.
- Downloads go to your system Downloads folder.
- First run: Windows SmartScreen → More info → Run anyway (the app is not code-signed).
- Phase 14 (v0.14.0): “Kirim ke Muse” — one-click send of a video's metadata to Muse (Worker bell + Telegram bot). See PHASE-14-REPORT.md.

## Stack

Electron · React · TypeScript · Tailwind CSS · SQLite

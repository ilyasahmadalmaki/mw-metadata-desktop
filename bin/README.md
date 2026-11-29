# Downloader binaries — NOT committed to git

The YouTube Downloader (Phase 12) needs three Windows binaries, bundled
into the installer by electron-builder (`extraResources` in
`electron-builder.yml`):

| File | Version | License | Size |
|---|---|---|---|
| `bin/win/yt-dlp.exe` | yt-dlp 2026.11.23 | The Unlicense | ~24 MB |
| `bin/win/node.exe` | Node.js v22.23.5 LTS portable | MIT | ~87 MB |
| `bin/win/ffmpeg.exe` | FFmpeg 9.1 essentials (gyan.dev) | LGPL | ~111 MB |

Combined: **~221 MB** on top of the app itself. The installer will be
much bigger than v0.11.0 — this is the accepted cost of bundling (the
user chose "bundle in the installer" over downloading at runtime).

Why they are not in the repo: `ffmpeg.exe` alone exceeds GitHub's
100 MB single-file limit, so the binaries cannot be pushed. Instead,
fetch them on the build machine before packaging:

```powershell
node scripts/fetch-binaries.mjs
```

The script downloads the pinned versions above, verifies each `.exe`
starts with the MZ header (a real PE binary), and places them here.
`bin/linux/yt-dlp` is the Linux yt-dlp used by the automated tests on
this VM; it is not shipped in the Windows installer.

Node is bundled because yt-dlp cannot solve YouTube's player challenge
without a JavaScript runtime — without `--js-runtime node:<path>`, info
checks and downloads both fail. The bundled `node.exe` guarantees a
runtime exists on the user's PC; system Node installs are only
fallbacks (see `discoverNode()` in `electron/engine/downloader.ts`).

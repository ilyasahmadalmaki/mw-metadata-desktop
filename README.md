# BRINGAS METADATA

Aplikasi desktop Windows buat ngulik metadata YouTube — video, channel,
playlist, bulk, search, DNA Evolution Tracker, YouTube Downloader, plus
**Kirim ke Muse**: sekali klik, metadata video berubah jadi blueprint
channel lengkap di dalam aplikasi.

Dibangun di atas engine [MW Metadata](https://github.com/mattwright324/youtube-metadata)
(MIT © 2020 Matthew Wright). **Tanpa API key YouTube pribadi** — aplikasi
pakai proxy resmi author (`ytapi.apps.mattw.io`).

## Yang bisa dilakukan

| Modul | Isinya |
| --- | --- |
| Video / Channel / Playlist Scraper | Metadata lengkap satu video, channel, atau playlist |
| Bulk Scraper | Banyak URL, playlist, dan channel sekaligus |
| Search Explorer | Cari video lewat YouTube search, langsung ambil metadata-nya |
| Downloader | Download video/audio pakai yt-dlp + FFmpeg (format picker, time range, subtitle) |
| DNA Evolution Tracker | Snapshot channel dari waktu ke waktu, bandingin, bikin blueprint channel |
| Hasil Muse | Blueprint dari Muse — progress, revisi, kunci, lanjutan per video |

## Kirim ke Muse → Hasil Muse

1. Buka video di **Video Scraper** (atau dari **Search Explorer**), klik
   **Kirim ke Muse**. Aplikasi membunyikan bel (Cloudflare Worker) dan
   mengirim metadata ke bot Telegram lo — Muse membangun blueprint-nya.
2. Blueprint muncul di tab **Hasil Muse**, lengkap dengan progress
   (Terkirim → Membangunkan Muse → Muse sedang bekerja → Selesai).
3. Di tiap blueprint lo bisa:
   - **Salin per bagian** — nama channel, deskripsi, formula judul, tag
     (masing-masing ada tombol salinnya sendiri).
   - **Revisi** — ketik yang mau diubah, blueprint baru menimpa yang lama.
   - **Kunci** — kalau sudah final, kunci blueprint-nya. Revisi ketutup,
     dan tiap blueprint bisa **dilanjut**: minta judul + deskripsi + tag
     buat video ke-2, ke-3, dst. Lanjutan selalu nempel ke blueprint
     induknya — nggak bakal kecampur sama blueprint lain.
   - **Hapus** — hapus kiriman (revisi & lanjutan ikut terhapus), pakai
     konfirmasi dulu.
4. Blueprint yang sudah dikirim sebelum v0.15.0 tidak punya hasil
   di aplikasi (cuma ada di chat) — kirim ulang kalau mau masuk Hasil Muse.

Pengaturan bel + bot ada di **Settings → Kirim ke Muse** (bot token,
chat ID, Worker URL, bell key). Rahasia itu cuma tersimpan di PC lo,
tidak pernah dikirim ke mana pun kecuali ke Worker/bot lo sendiri.

## Install (Windows)

Butuh: [Node.js 20+](https://nodejs.org/) (sudah termasuk npm).

```powershell
# 1. Download repo ini (Code → Download ZIP), lalu extract
# 2. Di PowerShell, di dalam folder project:
npm install-scripts approve esbuild electron-winstaller   # npm 11+ memblokir install script secara default
npm ci
node scripts/fetch-binaries.mjs   # download yt-dlp, ffmpeg, Node (~221 MB)
npm run build
npm run dist:win-portable         # .exe portable di folder release/
# atau: npm run dist:win          # installer NSIS di folder release/
```

Jalanin tanpa packaging: `npx electron .` setelah `npm run build`.

## Catatan

- **Data lo** (history, snapshot DNA, kiriman Muse) tersimpan di
  `%APPDATA%\mw-metadata-desktop` dan terbawa tiap update versi.
- **Download** selalu masuk folder Downloads sistem.
- **DevTools terkunci** di build produksi (F12 / Ctrl+Shift+I tidak
  berfungsi) supaya aplikasi tidak gampang diutak-atik. Ini menutup
  utak-atik runtime kasual — bukan klaim anti-bongkar total, karena
  tidak ada aplikasi Electron yang bisa menjanjikan itu.
- **SmartScreen**: aplikasi belum code-signed, jadi saat pertama jalan
  klik **More info → Run anyway**.
- **Waktu** tampil dalam WIB (Asia/Jakarta); data mentah di export tetap
  UTC. Waktu arsip Wayback tetap UTC (arsip, sengaja).
- **Versi**: lihat `CHANGELOG.md` / laporan `PHASE-*-REPORT.md` untuk
  riwayat per fase.

## Stack

Electron · React · TypeScript · Tailwind CSS · SQLite · yt-dlp · FFmpeg

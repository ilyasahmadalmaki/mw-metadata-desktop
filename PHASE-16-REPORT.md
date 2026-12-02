# PHASE 16 — v0.16.0: Rompak Total UI Neon Hacker + Fix Semua Bug (2026-12-02)

Scope disetujui user 2026-12-02 15:37 WIB ("ya bro gue setuju semua"), gas ngoding 15:43 WIB
("GAS NGODING!!!!!! ROMBAK TOTAL!!! FIX SEMUA BUG!! UPDATE README.MD BIAR LEBIH ENAK.. GASSSSSSSS").

## Yang diimplementasikan

### 1. Tombol hapus di Hasil Muse
- Ikon tempat sampah per kartu thread + tombol Hapus di detail blueprint.
- Konfirmasi dua langkah dulu (inline, bukan `confirm()` browser): "Hapus thread ini?
  Revisi & lanjutan ikut terhapus." / "Ya, hapus" / "Batal".
- Menghapus parent = hapus seluruh thread (revisi + lanjutan). Menghapus satu
  follow-up = hapus baris itu saja. "Hapus semua" TIDAK masuk scope.
- Engine: `deleteMuseJobThread(jobId)` di `electron/engine/history.ts`
  (`DELETE WHERE job_id = ? OR parent_job_id = ?`); handler `mw:muse-delete-job`.

### 2. Blueprint bersih — tanpa "— dari `video.xxx`"
- **Tampilan:** `shared/blueprint.ts` (baru, murni) — `cleanBlueprintText()` membuang
  semua fragmen sitasi inline ("— dari `video.title`", "(dari `video.tags`, 26 tag)",
  "— mengikuti struktur `video.title` sumber", "— dari `thumbnails[0]` (1280×720)",
  varian koma/dan/pemisah) dan merapikan spasi. Data mentah tetap tersimpan di job,
  jadi ketertelusuran tidak hilang — hanya tidak dicetak.
- Prosa sah yang kebetulan mengandung kata "dari" tanpa field backtick
  (mis. "(dari kata-kata di judul sumber)") dipertahankan — diuji eksplisit.
- Alasan pendek di daftar nama dipertahankan tapi diformat rapi
  (nama tebal, alasan singkat di bawah).
- **Generasi:** template blueprint hook diubah — aturan kejujuran sekarang melarang
  sitasi inline di teks blueprint (fakta tetap hanya dari job JSON).
  File: `~/workspace/goals/mw-metadata-desktop/files/kirim-ke-muse-blueprint-template.md`
  dan `kirim-ke-muse-hook-setup.md` (bagian "Phase 16: continuations + no-citation rule").
- **Tidak perlu re-deploy Worker** (bell menyimpan job apa pun berdasarkan jobId;
  /result per-jobId; lanjutan memakai jalur yang sama).

### 3. Tombol salin per bagian
- `splitBlueprintSections()` + `extractSectionCopy()` di `shared/blueprint.ts`.
- Nama channel → "Salin nama" (satu nama per baris, tanpa nomor/bintang).
- Setting YT Studio → "Salin deskripsi" (blockquote pertama, tanpa `>`).
- Formula judul → "Salin formula judul" (isi bagian utuh).
- Tag → "Salin tag" (paragraf koma utuh ATAU daftar bullet berlabel tebal —
  kedua bentuk yang muncul di blueprint TOKYO dan Vietnam).
- Tombol "Copy blueprint" utuh tetap ada. Bagian Sumber tidak dapat tombol salin.

### 4. Deskripsi `>` mentah — DIPERBAIKI (bug renderer)
- Akar masalah: blueprint menulis deskripsi sebagai blockquote Markdown (`> …`);
  `renderMarkdown` tidak mengenal blockquote sehingga `>` tercetak mentah.
- Fix: `shared/markdown.ts` — baris `> ` berurutan jadi satu `<blockquote>`
  (prefix dibuang SEBELUM escaping, jadi tidak ada `&gt;` yang bocor);
  baris `>` kosong jadi `<br>` di dalam quote. `>` di tengah prosa tetap di-escape.
- CSS di `components/MarkdownView.tsx`: border kiri cyan 3px + latar cyan redup.

### 5. Cancel Downloader — BENAR-BENAR JALAN + konfirmasi
- Diagnosis (dari kode, bukan tebakan): di Windows Node TIDAK PERNAH melaporkan nama
  sinyal SIGTERM/SIGKILL (event close menerima signal null), jadi cek lama
  `signalName === 'SIGTERM'` tidak pernah bisa mengklasifikasi cancel; renderer juga
  diam-diam mengabaikan return `false` dari `downloadCancel`.
- Fix: flag eksplisit `cancelledJobs` (Set) + `taskkill /PID <pid> /T /F`
  (membunuh pohon proses termasuk ffmpeg) + fallback SIGTERM lalu SIGKILL 2 dtk;
  handler close memakai `isCancelledClose(flag, signal)` — flag menang, nama sinyal
  POSIX jadi fallback. Fungsi murni ini tinggal di `downloaderFormats.ts` supaya
  bisa diuji unit (kasus Windows: cancelled=true, signal=null).
- UI: konfirmasi inline dulu ("Batalin download ini? File yang sudah terunduh
  sebagian akan dihapus." / "Ya, batalin" / "Lanjut download"); setelah klik,
  UI langsung optimis tampil "Download dibatalkan."; kalau job sudah tidak ada,
  tampil pesan "Download sudah tidak berjalan — mungkin sudah selesai atau gagal.";
  `.part`/`.ytdl` dibersihkan. Bug stale-closure (cancel sempat muncul sebagai
  error merah "Download cancelled.") diperbaiki via `progressRef`.

### 6. Kunci blueprint + lanjutan per blueprint (anti-bentrok)
- Tombol Kunci/Buka kunci di action bar detail. Kunci = blueprint final, kolom revisi
  tertutup; buka kunci bisa, pakai konfirmasi ("Buka kunci? Blueprint bisa direvisi
  lagi — lanjutan yang sudah ada tetap tersimpan.").
- Blueprint terkunci menampilkan kotak "Lanjutan — video berikutnya": user minta
  judul + deskripsi + tag video ke-2/ke-3 dst. Hasil menempel di bawah blueprint induk
  sebagai entri per video ("Video ke-2", "Video ke-3", …), urut createdAt.
- **Anti-bentrok:** tiap lanjutan diikat ke SATU parent jobId; hook hanya diberi
  blueprint induk itu sebagai konteks (parent job + parent result + continuationNote)
  — blueprint lain tidak pernah dibaca. Tampilan bersarang per blueprint, bukan list global.
- Engine: `buildMuseContinuationJob()` (kind `'continuation'`, `continuationNote`,
  blok video minimal, jobId + resultToken sendiri); handler `mw:muse-send-continuation`
  menolak kalau parent bukan kind 'job' atau belum terkunci ("Lock the blueprint
  first…"); `mw:muse-set-locked` hanya untuk kind 'job' (follow-up tidak bisa dikunci).
- Kolom `locked INTEGER NOT NULL DEFAULT 0` di tabel `muse_jobs` + migrasi PRAGMA
  `table_info` untuk DB lama (sekali jalan).

### 7. Kunci DevTools
- Build produksi: `webPreferences.devTools: false` (kecuali `MW_DEV=1` atau
  `MW_ALLOW_DEVTOOLS=1`); `before-input-event` memblokir F12 / Ctrl+Shift+I/J/C;
  `devtools-opened` → langsung `closeDevTools()`.
- Batas jujur (sudah dijelaskan ke user dan diterima): ini menutup utak-atik runtime
  kasual, BUKAN membuat file asar tidak bisa dibongkar orang yang niat. Rahasia user
  (bot token, bell key) tidak ada di dalam kode — hanya di Settings milik user.
- Konsekuensi tes: E2E harus meluncurkan app dengan `MW_ALLOW_DEVTOOLS=1`
  supaya CDP bisa attach (sudah dicatat di header `tests/e2e.mjs`).

### 8. UI revamp — NEON HACKER + rombak posisi/layout
- Token tema baru di `src/index.css`: ink `#07070c`, panel `#0d0d14` / `#14141f`,
  edge `#23233a`, neon cyan `#22d3ee` + magenta `#f472b6`; seleksi cyan; thumb slider
  dual-range ungu → cyan.
- Swap global violet → cyan: 226 penggantian di `src/**/*.tsx|ts|css`; NOL utility
  violet tersisa di src (satu-satunya "violet" adalah komentar penjelas di index.css).
- Sidebar ditulis ulang: bisa diciutkan (w-60 ↔ w-16, tersimpan di localStorage
  `bringas-sidebar-collapsed`), brand mark gradient cyan→fuchsia + glow, item aktif =
  teks cyan + tint + bar glow kiri + dot, footer = dot status saat diciutkan.
- Command Palette baru (`components/CommandPalette.tsx`): Ctrl/Cmd+K, filter 14 modul
  berdasarkan label/deskripsi, ArrowUp/Down + Enter + Esc, klik backdrop menutup;
  dibuka dari Topbar ("Cari modul… Ctrl K").
- ModuleShell: garis gradient cyan→fuchsia di bawah header halaman.
- Dashboard: quick access Hasil Muse + kartu cyan "Blueprint terbaru" (blueprint
  kind 'job' + done pertama di list) yang mengarah ke Hasil Muse.
- Hasil Muse: list thread lebih sempit (`lg:w-72`), detail lebih lebar + sticky action
  bar (label blueprint / badge kunci / salin / unduh .md / kunci / hapus),
  kartu thread jadi `<div role="button">` (perbaikan nested-button) dengan tombol
  hapus yang muncul saat hover/fokus, hitungan "N revisi · N lanjutan" per kartu.
- Downloader: layout 2 kolom (input/format kiri, progress/hasil kanan) + empty state
  kolom kanan ("Belum ada download — progress dan hasil muncul di sini begitu
  download jalan."). Semua hook E2E dipertahankan
  (`#dl-url`, `#dl-search`, `#dl-format`, `#dl-progress`, `#dl-progress-bar`,
  `#dl-progress-percent`, `#dl-range-start`/`#dl-range-end`, `#dl-custom`).

### 9. README baru + versi 0.16.0
- README ditulis ulang (Bahasa Indonesia): tabel fitur 6 kelompok modul, alur
  "Kirim ke Muse → Hasil Muse" (salin per bagian, revisi, kunci, lanjutan anti-clash,
  hapus), catatan Settings/rahasia, Install Windows (langkah npm-11 yang terbukti),
  Catatan (data dir, kunci DevTools + batasnya, SmartScreen, WIB vs UTC, laporan fase).

## File yang diubah / dibuat
- Baru: `shared/blueprint.ts`, `src/components/CommandPalette.tsx`.
- Diubah: `electron/main.ts`, `shared/markdown.ts`, `shared/mwApi.ts`,
  `electron/preload.ts`, `electron/ipc.ts`, `electron/engine/history.ts`,
  `electron/engine/museSend.ts`, `electron/engine/downloader.ts`,
  `electron/engine/downloaderFormats.ts`, `src/index.css`,
  `src/components/Sidebar.tsx`, `src/components/Topbar.tsx`,
  `src/components/ModuleShell.tsx`, `src/components/MarkdownView.tsx`,
  `src/pages/DashboardPage.tsx`, `src/pages/MuseResultsPage.tsx`,
  `src/pages/DownloaderPage.tsx`, `src/lib/store.ts`, `README.md`,
  `package.json` (versi 0.16.0), `tests/unit.test.mjs`,
  `tests/electron-runner/main.js`, `tests/e2e.mjs`,
  `~/workspace/goals/mw-metadata-desktop/files/kirim-ke-muse-blueprint-template.md`,
  `~/workspace/goals/mw-metadata-desktop/files/kirim-ke-muse-hook-setup.md`.

## Hasil tes (2026-12-02)
- **Typecheck: lolos** (`tsc --noEmit` app + electron, exit 0).
- **Build: lolos** (`npm run build` exit 0; vite + electron + preload CJS + sql-wasm).
- **Unit: 47/47** (41 lama + 6 baru: cleanBlueprintText terhadap fragmen blueprint
  TOKYO/Vietnam asli, splitBlueprintSections, extractSectionCopy
  nama/deskripsi/judul/tag, renderMarkdown blockquote, buildMuseContinuationJob,
  isCancelledClose termasuk kasus Windows cancelled=true + signal=null).
- **Harness Electron: 41/42.** Baru: "muse jobs Phase 16: lock, continuation,
  thread delete" LULUS; "downloader start + cancel kills a 1080p download
  mid-flight" LULUS (9,5 dtk). Satu-satunya gagal = `waybackForVideo finds page
  and thumbnail captures: fetch failed` — flaky Wayback yang sudah dikenal
  (modul archive tidak disentuh fase ini); curl langsung ke CDX beberapa menit
  kemudian mengembalikan capture normal (20091218143438), jadi ini gangguan
  layanan/egress, bukan regresi.
- **E2E run 1: 78/84.** Semua cek Phase 16 LULUS (sidebar ciut/bentang, Ctrl+K
  buka/tutup, daftar modul, Hasil Muse, keep-alive). Gagal: 2 Archive (Wayback
  flaky, sama seperti harness) + 3 Downloader (`yt-dlp finished but no file was
  produced` — bot wall di IP egress VM) + 1 cek empty-state Downloader yang
  penempatannya salah (dicek SETELAH download gagal, padahal halaman memang
  menampilkan error download itu — bukan bug app).
- **E2E run 2 (setelah cek empty-state dipindah ke kunjungan pertama):
  82/84.** Yang tersisa hanya 2 cek yang sama-sama menunggu download selesai di VM
  ("audio download completes", "download-complete survives tab switch") — keduanya
  terblokir `yt-dlp finished but no file was produced` yang sama. Bukti ini
  lingkungan, bukan regresi: di run 2 ini "progress bar moves" dan kedua cek
  Archive LULUS tanpa perubahan kode; harness membuktikan jalur download jalan
  (start + cancel 1080p lulus); dan probe IPC langsung di Fase 15 menghasilkan
  file .m4a lengkap 3.447.032 byte. Di PC user (IP rumah lebih bersih) download
  ini diharapkan jalan normal — perlu konfirmasi user.
- **Nol console error** di kedua run E2E.

## Catatan untuk user
- **Tidak perlu re-deploy Worker.** Bell + /result sudah mendukung lanjutan
  (job apa pun berdasarkan jobId).
- **Dua kiriman lama yang stuck** ("Muse belum merespon", 14:59 + 15:05 WIB
  2026-12-02) sekarang bisa dihapus dari dalam app pakai tombol tempat sampah
  di Hasil Muse setelah install v0.16.0.
- **Install di PC:** seperti biasa — `git pull`, `npm install-scripts approve esbuild electron-winstaller`
  (kalau node_modules baru), `npm ci`, `npm run build`, `npm run dist:win`.
  Pastikan 3 binari tetap ada di `bin\win\` sebelum packaging.
- **E2E butuh `MW_ALLOW_DEVTOOLS=1`** saat meluncurkan app untuk tes
  (`MW_ALLOW_DEVTOOLS=1 npx electron . --no-sandbox --remote-debugging-port=9222`).
- Observasi (bukan bug fase ini, dicatat saja): saat download gagal, kotak error
  menampilkan teks mentah Electron ("Error invoking remote method
  'mw:download-start': DownloaderError: ...") — bisa dirapikan di fase berikutnya
  kalau user mau.
- **TIDAK di-push ke GitHub** — menunggu kata user.
- Di luar scope (tetap ditahan, jangan dibangun tanpa kata user): checklist progres
  per blueprint, verifikasi durasi Downloader, badge/toast/search Hasil Muse,
  preview thumbnail sumber di detail blueprint, snapshot DNA otomatis.

# Kirim ke Muse — Hook setup (Muse-side)

Cara pasang hook "Kirim ke Muse" di Muse kamu sendiri, supaya klik
**Kirim ke Muse** di BRINGAS METADATA berubah jadi blueprint channel
di chat kamu + di tab **Hasil Muse** aplikasi.

## Cara kerja (singkat)

Aplikasi dan Muse tidak pernah ngobrol langsung. Yang ada adalah
"kotak surat" di internet (Cloudflare Worker): aplikasi menaruh
metadata video di sana, lalu hook di Muse mengecek kotak surat itu
tiap 10 detik. Ada surat baru → Muse ambil, bikin blueprint, taruh
jawabannya balik di kotak surat yang sama → aplikasi menampilkan
di tab Hasil Muse.

## Yang kamu butuhkan (sebelum pasang hook)

1. **Worker bel kamu sendiri** — deploy dari folder `worker/` repo ini
   (single-file `worker-single.js`, sudah termasuk route `/result` buat
   tulis-balik). Buat KV namespace `BELL_KV` dan secret `BELL_KEY`
   di akun Cloudflare kamu. Langkah deploy ada di `worker/DEPLOY.md`.
2. **Bot Telegram kamu sendiri** — bikin lewat @BotFather, catat token
   + chat ID kamu.
3. **Isi 4 setting di aplikasi** (Settings → Kirim ke Muse): bot token,
   chat ID, URL Worker kamu, bell key kamu.

## Pasang hook

File-file di folder ini (`muse-hook/`):

- `kirim-ke-muse-bell.sh` — script hook-nya.
- `kirim-ke-muse-blueprint-template.md` — format blueprint yang
  dibangun Muse tiap ada job baru.
- `kirim-ke-muse-hook-setup.md` — file ini (protokol kerja Muse
  pas kebangun).

Langkahnya:

1. **Ganti `BELL_URL`** di `kirim-ke-muse-bell.sh` dengan URL Worker
   kamu. Satu baris itu doang — kalau lupa, hook kamu malah ngecek
   bel orang lain dan Muse kamu kebangun buat job dia.
2. **Kasih 3 file ini ke Muse kamu** dan minta pasang hook-nya.
   Muse kamu yang simpan script ke folder hook-nya, daftarin hook,
   dry-run, terus **enable**. Hook baru default-nya nonaktif — kalau
   tidak di-enable, hook tidak jalan walau script sudah ada.
3. **Tes**: klik Kirim ke Muse di aplikasi → maksimal ~10 detik
   blueprint muncul di chat kamu + di tab Hasil Muse.

## Protokol kerja Muse pas kebangun (buat Muse kamu)

1. Ambil job-nya (`GET {bellUrl}/job/{jobId}`).
2. Langsung tulis status working: `POST {bellUrl}/result` dengan
   header `x-result-token: <job.resultToken>` dan body
   `{"jobId": "<jobId>", "status": "working"}` — aplikasi menampilkan
   "Muse sedang bekerja".
3. Bangun blueprint mengikuti
   `kirim-ke-muse-blueprint-template.md`, HANYA dari job JSON.
4. Tulis hasil: `POST {bellUrl}/result` dengan header yang sama,
   body `{"jobId": "<jobId>", "status": "done", "blueprint": "<markdown>"}`
   (bangun JSON-nya dengan jq dari file blueprint). Kalau gagal:
   `{"jobId": "<jobId>", "status": "failed", "error": "<alasan>"}`.
5. Sampaikan blueprint singkat di chat. Jangan kirim teks lengkap
   dua kali (sekali di chat, sekali di aplikasi).

Aturan-aturan:

- **Revisi** (`job.kind === "revision"`): ambil job induk
  (`GET /job/{parentJobId}`) + blueprint sebelumnya
  (`GET /result/{parentJobId}`, 404 = belum ada), terapin
  `job.revisionNote`, tulis blueprint revisi di bawah jobId
  **revisi itu sendiri**. Aplikasi menimpa tampilan induk.
- **Resep video** (`job.kind === "continuation"`): ambil job induk +
  blueprint TERKUNCI-nya (`GET /result/{parentJobId}`, 404 = tidak
  ada — sampaikan dan berhenti), terapin `job.continuationNote`
  (tema video opsional; kosong = resep standar), tulis di bawah
  jobId **lanjutan itu sendiri** (format di template § "Resep
  Video": Judul, Deskripsi video, Tag, Kategori, Thumbnail).
  Cakupan HANYA blueprint induk — blueprint lain tidak pernah jadi
  konteks. Pakai `job.lockedName` sebagai nama channel di mana-mana,
  jangan placeholder "[Nama Channel]".
- **Thumbnail harus beda tiap video.** Sebelum nulis bagian
  Thumbnail resep: lihat thumbnail sumber dari URL maxres di
  `job.video.thumbnails`, lalu cek `job.previousThumbnails` (brief
  resep-resep sebelumnya). DNA niche tetap, tapi ubah objek, outfit,
  palet warna, dan komposisi (minimal tiga dari empat) dibanding
  sumber DAN tiap video sebelumnya. Buat juga gambar thumbnail-nya
  di chat (1280×720, ikut brief persis) dan lampirkan — user
  download dari chat; aplikasi menyimpan teks resep + brief-nya.
- **Tanpa sitasi inline, selamanya.** Blueprint tidak boleh berisi
  "— dari `video.xxx`" / "(dari `video.xxx`)". Aplikasi membuang
  fragmen itu di tampilan sebagai jaring pengaman, tapi generasi
  tidak boleh menulisnya.
- **resultToken ada di dalam job JSON** — itu BUKAN bell key, dan
  tidak boleh di-print atau dikirim ke user di chat.
- **Jalur fallback Telegram** (fetch job dari bel gagal): tidak ada
  resultToken, jadi tulis-balik dilewati dan blueprint hanya ada di
  chat — sampaikan itu saat delivery.

## Kalau tidak jalan

- **Hook tidak pernah bunyi**: cek `BELL_URL` di script sama dengan
  URL Worker di setting aplikasi. Kalau beda, hook ngecek bel yang salah.
- **Blueprint cuma muncul di chat, tab Hasil Muse stuck di
  "Membangunkan Muse…"**: Worker kamu masih kode lama tanpa route
  `/result`. Deploy ulang dari `worker-single.js` repo ini.
- **Hook tidak jalan sama sekali**: pastikan hook sudah di-enable
  (baru dibuat = nonaktif).
- **Bell tidak berbunyi**: cek bell key di setting aplikasi sama
  dengan secret `BELL_KEY` di Worker kamu.

## Keamanan (baca dulu)

- Hook cuma baca endpoint publik (`/latest`, `/job/:id`) — tidak
  pernah pegang rahasia. Bell key + bot token hanya ada di setting
  aplikasi kamu, tidak pernah ada di file-file ini.
- URL bel boleh dibagi ke Muse yang bersangkutan — endpoint bacanya
  memang publik, isinya cuma metadata YouTube yang sudah publik.
  Yang dijaga adalah kunci tulisnya: bell key (buat bikin job) dan
  resultToken per job (buat nulis hasil).
- **Satu bel = satu Muse.** Dua Muse pakai satu bel yang sama bisa
  jalan, tapi dua-duanya kebangun dan bikin blueprint buat job yang
  sama, terus balapan nulis hasil — yang nulis terakhir yang menang,
  dan di aplikasi cuma muncul satu blueprint. Kalau memang mau
  berbagi satu bel, Muse yang kedua cukup baca + sampaikan di chat,
  jangan tulis balik ke `/result`.

# PHASE 15 REPORT — BRINGAS METADATA (v0.15.0)

**Version:** 0.15.0 (from 0.14.0)
**Date:** 2026-12-02
**Feature:** results come home — Muse's blueprint is visible inside the app
(Hasil Muse tab with a staged progress bar), tab switches no longer reset
any work page, and every result gets a revision box so the user can ask Muse
to revise it and get the revised blueprint back in the app.

This phase answers the user's three requests from 2026-12-02, in his words:
(1) "hasil dari muse harus kebaca di aplikasi" — the blueprint must be
readable in the app, with a progress bar or a tab; (2) "setiap bolak balik
tab itu ga reset" — switching tabs must not wipe the scrape in progress or
the download display; (3) "hasil dari muse itu ada kolom revisi" — a
revision/follow-up box on each result, Muse answers again.

Decisions he locked in the same discussion: revision = **OVERWRITE** ("untuk
kolom revisi itu ditimpa aja" — the revised blueprint replaces the old one,
no version history kept); a progress bar per blueprint is **REQUIRED**, with
stage labels like "sedang membangunkan muse" and "muse sedang bekerja"; and
"lakukan yg terbaik" for every undecided sub-choice.

## 1. The tab-reset bug — cause and fix

**Cause (verified by reading the code, not guessed):** `src/App.tsx`
rendered only the active page. Every page kept its state in local
`useState`, so leaving a page unmounted it and destroyed its state. The
download itself kept running in main, but the page's
`onDownloadProgress` subscription was torn down, so the display forgot it
— exactly what the user saw.

**Fix — selective keep-alive (`src/App.tsx`):** the eleven work pages
(video, channel, playlist, bulk, search, downloader, muse-results,
thumbnails, archive, api, dna) are now rendered **always**, hidden with
`display:none` when inactive. Dashboard, History and Settings still
remount fresh on every visit — they show live data, so freshness matters
more than preserved input there.

**Side effect that had to be fixed:** four pages opened their prefill only
on mount (`useEffect(..., [])`) — Video, Channel, Playlist, DnaTracker.
Under keep-alive they mount once, so a History reopen or a Search "Get
metadata" click after the first visit would have been silently ignored.
All four effects now depend on their prefill value and run whenever it
changes (Bulk already used this pattern). The existing E2E
history-reopen and Search Get-metadata checks cover this regression.

## 2. Results in the app — the two-way Worker

The Worker bell (Phase 14) was one-way: the app rang it, Muse read the
job. Phase 15 makes it two-way so the app can fetch Muse's answer.

**Worker (`worker/bell.mjs`, `worker/worker-single.js` regenerated):**

- `POST /result` — Muse writes a result. Requires header
  `x-result-token` matching the `resultToken` stored with the job;
  missing/wrong token → 401. Body `{jobId, status, blueprint?, error?}`:
  status `working` | `done` | `failed`; `done` requires a non-empty
  blueprint (≤100,000 chars). A job sent by app < 0.15.0 has no
  `resultToken` stored and can **never** accept a result → 401. Unknown
  job → 404. Writes are idempotent — a later write overwrites the stored
  result (this is what makes revision overwrite work). KV key
  `result:<jobId>`.
- `GET /result/:id` — public read. `404 {ok:false, reason:"not_found"}`
  until Muse writes one.
- POST routes never CORS; OPTIONS allows `x-result-token`.

**⚠ The user MUST re-deploy the Worker** for in-app results to flow: the
live Worker (`gentle-scene-ad6fbellkv`) still runs the Phase 14 code,
which has no `/result` routes. Until he pastes the new
`worker/worker-single.js` into the Cloudflare dashboard and clicks
Deploy (~2 minutes, same steps as the first deploy), the app's polling
just stays on "Membangunkan Muse…". `worker/DEPLOY.md` documents the
single-file dashboard path and the `/result` curl tests.

**App side — per-job token + local record + polling:**

- Every send now generates a `resultToken` (UUID) in main
  (`electron/ipc.ts`, `crypto.randomUUID()`), included in the job JSON
  the bell stores. The token is never shown in the UI and never sent to
  chat — it only travels app → Worker (inside the job) and Muse → Worker
  (as the write header).
- Each send is recorded in a new SQLite table `muse_jobs`
  (`electron/engine/history.ts`): job_id, video_id, title, channel_title,
  source, kind (`job` | `revision`), parent_job_id, revision_note,
  status (`pending` | `working` | `done` | `failed`), blueprint, error,
  created_at, updated_at. `updateMuseJobResult` uses `COALESCE` so a
  `working` update never blanks a stored blueprint/error.
- `App.tsx` polls `musePollResults()` on mount and every 10 s **while
  any job is pending/working**, then stops. The poller fetches
  `GET /result/<jobId>` per open job and updates the row when a result
  appears; a failed fetch never marks a job failed.
- New IPC: `mw:muse-list-jobs`, `mw:muse-poll-results`,
  `mw:muse-send-revision`; `mw:muse-send` now returns the jobId and
  records the send (status `pending` when the bell rang, `failed` +
  send error when it didn't; recording is wrapped so it never breaks the
  send result). `MuseSendSource` gained `'muse-results'`.

**Hook (`kirim-ke-muse-bell`, prompt updated 2026-12-02, still enabled):**
on a new job the worker (1) fetches the job, (2) immediately POSTs
`{status:"working"}` to `{bellUrl}/result/{jobId}` with the job's own
`x-result-token` (never the bell key; never printed or sent to the user),
(3) for revisions fetches the parent job + parent result and applies
`revisionNote`, (4) POSTs `{status:"done", blueprint}` (or
`{status:"failed", error}`) under the job's OWN jobId, (5) still delivers
the blueprint in chat. The Telegram-fallback path has no token, so it
skips the write-back and says so. Setup doc:
`~/workspace/goals/mw-metadata-desktop/files/kirim-ke-muse-hook-setup.md`.

## 3. Hasil Muse page (`src/pages/MuseResultsPage.tsx`)

New module "Hasil Muse" (sidebar, after Downloader, lucide `Sparkles`):

- **Thread list** of parent jobs only, newest first — title, channel,
  source, time-ago label (ticking every 15 s), status badge.
- **Staged progress, 4 stages:** Terkirim → Membangunkan Muse → Muse
  sedang bekerja → Selesai, with Indonesian status text. The stage comes
  from the job status: `pending` = "Membangunkan Muse…",
  `working` = "Muse sedang bekerja…", `done` = blueprint shown,
  `failed` = error shown with a **Kirim ulang** button.
- **5-minute UI-derived timeout** (never stored): if a job is still
  pending/working after 5 minutes the badge reads "Muse belum merespon"
  and the same Kirim ulang button appears. Kirim ulang re-runs the
  metadata lookup for the videoId, then sends it again as a **fresh job**
  (new jobId — re-ringing the same jobId would be silently ignored by
  the hook's dedupe).
- **Blueprint view:** rendered through the new `MarkdownView`
  (`src/components/MarkdownView.tsx` + pure `shared/markdown.ts` —
  headings, bold, code, lists, rules, bare-URL links; everything
  HTML-escaped first so a blueprint can never inject markup). Copy
  blueprint + download as `.md`.
- **Revision box** (textarea `#muse-revision-note` + "Kirim revisi"):
  sends a revision job — kind `revision`, parentJobId, revisionNote, a
  minimal video block (videoId, url, title?, channelTitle?), source
  `muse-results`. Disabled while a revision is in flight or before the
  first blueprint exists. **Overwrite semantics (user's decision):** the
  latest revision with a done blueprint replaces the parent's displayed
  blueprint; a pending/working revision shows the parent's blueprint with
  a "sedang merevisi" state; a failed revision shows its error but keeps
  the parent's blueprint. The revision history (notes + statuses, newest
  first) is listed below the box — the notes are kept, the blueprint is
  not versioned.
- **Manual refresh:** "Cek sekarang" re-polls + last-checked label.
- **Empty state:** "Belum ada kiriman", noting pre-0.15.0 jobs (like the
  LUNAR HOUSE click) have no in-app result — those jobs were sent without
  a resultToken, so the Worker can never accept a result for them.
- `MuseSendButton` refreshes the store's job list after a send with a
  jobId, so a fresh send appears in Hasil Muse immediately.

## 4. Files created / modified

**Created:**

- `shared/markdown.ts` — pure `renderMarkdown` (moved out of
  MarkdownView so unit tests can import it).
- `src/components/MarkdownView.tsx` — safe blueprint renderer.
- `src/pages/MuseResultsPage.tsx` — Hasil Muse page (~24 KB).

**Modified:**

- `worker/bell.mjs` — `POST /result` + `GET /result/:id`.
- `worker/worker-single.js` — regenerated via
  `scripts/make-worker-single.mjs` (new script; drops the `export`
  keyword, prepends the single-file header, appends the entrypoint).
- `worker/DEPLOY.md` — single-file is now the documented dashboard path;
  `/result` curl tests added.
- `shared/mwApi.ts` — `MuseSendSource` += `'muse-results'`;
  `MuseJobKind`, `MuseJob` += `resultToken?`, `kind?`, `parentJobId?`,
  `revisionNote?`; `MuseJobResult`, `MuseSentJob` (new types);
  `ModuleId` += `'muse-results'`; `MwApi` += `museListJobs()`,
  `musePollResults()`, `museSendRevision()`.
- `electron/engine/downloader.ts` — `startDownload` now creates the
  output folder (`mkdir -p`) before spawning yt-dlp, so a genuinely
  missing Downloads folder fails no longer with the misleading "no file
  was produced" error. (Found while chasing the E2E download flakes;
  the VM failures themselves turned out to be flaky YouTube egress —
  see §5. Note for dev: on this Linux VM Electron's
  `getPath('downloads')` returns `$HOME`, not `~/Downloads`, because
  there is no `user-dirs.dirs`; app downloads land in `/home/hatch`.)
- `electron/engine/history.ts` — `muse_jobs` table + `recordMuseJob`,
  `listMuseJobs`, `getMuseJob`, `listPendingMuseJobs`,
  `updateMuseJobResult`.
- `electron/engine/museSend.ts` — `resultToken` (UUID default);
  `buildMuseRevisionJob`; `fetchMuseResult` (GET `/result/:id`, 404 →
  null, other non-OK → throws, 8 s timeout, validates jobId/status).
- `electron/ipc.ts` — `resultToken` generation in `mw:muse-send`;
  new handlers `mw:muse-list-jobs`, `mw:muse-poll-results`,
  `mw:muse-send-revision`.
- `electron/preload.ts` — the 3 new bridge methods.
- `src/lib/modules.ts` — `muse-results` module meta.
- `src/components/Sidebar.tsx` — `Sparkles` icon in the ICONS map.
- `src/lib/store.ts` — `museJobs` + `setMuseJobs`.
- `src/App.tsx` — selective keep-alive + App-level polling.
- `src/pages/VideoPage.tsx`, `ChannelPage.tsx`, `PlaylistPage.tsx`,
  `DnaTrackerPage.tsx` — prefill effects dep-based (keep-alive fix).
- `src/components/MuseSendButton.tsx` — refresh job list after send.
- `package.json` — version 0.15.0.
- `tests/unit.test.mjs` — 4 new bell tests + resultToken/revision/
  fetchMuseResult/markdown tests.
- `tests/electron-runner/main.js` — muse_jobs round-trip harness test.
- `tests/e2e.mjs` — `clickBtn`/`setField` scoped to visible elements
  (keep-alive mounts hidden pages); keep-alive checks (download-complete
  state, typed inputs) + Hasil Muse nav/empty-state checks.
- `~/workspace/goals/mw-metadata-desktop/files/kirim-ke-muse-hook-setup.md`
  — Phase 15 write-back section; status LIVE.

## 5. Tests

- **Typecheck (app + electron) + full build:** exit 0.
- **Unit (`npm run test:unit`): 41/41 pass** — including the 4 new bell
  result tests (not_found before write; token auth — missing/wrong token
  401, unknown job 404, pre-0.15 job without resultToken 401;
  status/blueprint validation + overwrite semantics; oversized blueprint
  400), resultToken (UUID generated, caller value used as-is),
  buildMuseRevisionJob (kind/parent/source/minimal video),
  fetchMuseResult (404 → null, 200 → result, 500 → throws, mismatched
  jobId → null), and renderMarkdown (headings/bold/lists/code/links +
  HTML escaping + no bold inside code).
- **Electron harness (`npm run test:electron`): 40/41 pass.** The new
  muse_jobs test passed (record job + revision, update one to done with
  a blueprint, pending list excludes it, working update keeps the
  blueprint). The single failure is the pre-existing flaky
  `waybackForVideo finds page and thumbnail captures` — Wayback CDX
  returned HTTP 500; confirmed still 500 by a direct curl the same day,
  and the archive module was not touched by Phase 15. Environmental,
  not a regression (same transient seen in earlier phases).
- **E2E (`node tests/e2e.mjs`): 72/77 pass** (three runs). Run 1 was
  67/77: 7 tracker/blueprint failures traced to the TEST, not the app —
  the checkbox selectors in `tests/e2e.mjs` were unscoped, so with
  keep-alive they clicked hidden checkboxes on Bulk/Search/Downloader
  pages instead of the tracker's snapshots; scoping them to visible
  elements fixed all 7 (run 2: 74/77). The 5 remaining failures in run 3
  are all environmental: 2 archive checks fail because Wayback CDX
  returns HTTP 500 (confirmed by direct curl the same day; the archive
  module was not touched), and the 3 downloader checks fail because the
  VM's YouTube egress is flaky — yt-dlp exits with no file and no
  progress on some attempts. The app's download path is proven working
  with the current build: a direct probe through the running app's IPC
  (same `downloadStart` the E2E calls) produced the complete Rick
  Astley 140 file (3,447,032 bytes) minutes after an E2E failure, and
  the same download passed in the Phase 12 run. A `mkdir -p` of the
  output folder was also added to `startDownload` (see §4) — it was
  added on the hypothesis that the VM's Downloads folder was missing;
  probing showed Electron's `getPath('downloads')` on this VM returns
  `$HOME` itself (no `user-dirs.dirs`), so the folder was never missing
  and the mkdir is hardening, not the fix for those failures.

## 6. What the user still has to do

1. **Re-deploy the Worker** (required for in-app results): open the
   `gentle-scene-ad6fbellkv` Worker in the Cloudflare dashboard, replace
   the code with the new `worker/worker-single.js`, Deploy. ~2 minutes.
   KV binding `BELL_KV` and the `BELL_KEY` secret stay as they are.
2. `git pull` / download the new source, `npm ci`, `npm run build`,
   then `npm run dist:win` (NSIS) or `npm run dist:win-portable` — same
   as before; the 3 binaries must already be in `bin\win\`.
3. The LUNAR HOUSE job from the first click will never get an in-app
   result (sent by 0.14.0, no resultToken). Re-send it from the Video
   page if he wants it in Hasil Muse.

## 7. Open items

- **Not built, proposed 2026-12-02 and unanswered:** sidebar badge count
  for newly arrived blueprints; toast/banner when a blueprint arrives;
  search/filter in the results list. Build only on his word.
- Push to GitHub only on his explicit word (standing rule).
- Release: he builds the exe on his Windows PC and publishes it, as
  with v0.10.0, unless he asks otherwise.
- Unchanged backlog: bulk concurrency (Settings 1–5 unused by engine),
  auto-update, code signing, scheduled DNA snapshots (Stage 7d),
  own-API-key fallback, the remaining "DNA Intelligence integration"
  half of Phase 3 beyond the Blueprint, truncated-download
  duration-verification fix (proposed, never approved — do not build).

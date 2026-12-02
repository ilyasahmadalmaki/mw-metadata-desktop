# Phase 17 Report — Resep Video + Kunci Pakai Ceklis (v0.17.0)

Date: 2026-12-03 ~04:15 WIB. Status: **built + tested, NOT pushed** (push waits for the user's word, per standing rule).

## What the user asked (2026-12-03 03:52 + 03:54 WIB)

1. Once a blueprint is locked, the user's only next step is asking for a **video recipe** — video 1, 2, 3… — each complete with title, description, tags, category, **and a thumbnail**.
2. Every thumbnail MUST differ from the competitor's thumbnail AND from every earlier video's thumbnail in the same channel — different **object, outfit, colour, composition** — same niche DNA, never deviating from it. Reason: avoid reused / repetitive-content flags.
3. Locking now runs a **checklist**: pick the channel name (from the blueprint's 3 options) + confirm the YT Studio settings are applied. Only then the lock saves, and only then recipes can be requested. The locked name is used in every recipe.

## What was implemented

### 1. Lock checklist (the gate)
- Clicking **Kunci** on an unlocked blueprint now opens a checklist panel instead of locking immediately:
  - **Name picker** — radio list from the blueprint's "Nama channel" section (`extractChannelNameOptions`); free-text field when the blueprint has no name section.
  - **Settings tick** — one checkbox: "Setting YT Studio sudah diterapkan — kategori, bahasa, dan deskripsi channel dari blueprint ini sudah dipasang."
  - **Simpan kunci** stays disabled until a name is picked AND the tick is on.
- The locked name + tick are stored on the thread (`locked_name`, `settings_confirmed` columns, with a PRAGMA migration for existing DBs).
- Unlocking clears both, so a re-lock runs the checklist again from scratch. Unlock still asks for confirmation first.
- Locked badges now show the name: "Terkunci · BASSLINE MIDNIGHT" (detail action bar + thread card).

### 2. Video recipes ("Resep video ke-N")
- The locked blueprint's continuation box is now the recipe box: label **"Resep video ke-N"** (N auto = recipes so far + 1), button **"Buatkan resep video ke-N"**.
- The note field is the **optional video theme** (e.g. "genre trap") — empty means a standard recipe; the recipe request itself is the action.
- Recipe cards are numbered **Video ke-1, ke-2, …** (was ke-2, ke-3 in Phase 16 — the first recipe IS video 1). Section header renamed "Resep video (N)"; thread counts say "N resep".
- Recipe job payload now carries:
  - `lockedName` — the locked channel name; recipes use it everywhere, no "[Nama Channel]" placeholders.
  - `previousThumbnails` — `[{videoNo, brief}]` of the earlier recipes in the thread (brief = the recipe's Thumbnail section, extracted by `extractThumbnailBrief`; pre-Phase-17 continuations without one simply have no brief).
- The hook template locks the recipe format: **## Judul (3 opsi)**, **## Deskripsi video** (blockquote), **## Tag**, **## Kategori**, **## Thumbnail** (+ explicit `Bedanya dari sumber:` and `Bedanya dari video ke-N:` lines).

### 3. Thumbnail differentiation rules (template + hook protocol)
- Before writing the brief, Muse must LOOK at the source video's thumbnail (maxres URL from the job) and check `previousThumbnails`.
- DNA stays (genre, mood, setting family); object / outfit / colour palette / composition must change — **at least three of the four** — versus the source AND versus every earlier recipe. Never reuse an earlier recipe's subject, palette, or layout.
- The actual thumbnail image (1280×720) is generated in chat per the brief and attached there; the app keeps the recipe text + the brief. In-app image needs a new transport (base64/hosting) — a Phase 18 candidate, not built here.

### 4. Compatibility note — old locks
- Threads locked before v0.17.0 (e.g. **BASSLINE MIDNIGHT**, locked + continued on 2026-12-02 evening) have no stored locked name. Recipes for them are blocked with a plain message: unlock, pick the name + tick the settings, lock again. One-time, ~30 seconds. This is enforced in main (`mw:muse-send-continuation`), not just in the UI.

## Files changed (13 in repo + 2 live hook docs)

Repo:
- `shared/mwApi.ts` — `MusePreviousThumbnail`, `MuseJob.lockedName` / `previousThumbnails`, `MuseSentJob.lockedName` / `settingsConfirmed`, `museSetLocked` signature.
- `shared/blueprint.ts` — `extractChannelNameOptions`, `extractThumbnailBrief`.
- `electron/engine/museSend.ts` — `buildMuseContinuationJob` takes `lockedName` + `previousThumbnails`; empty note / empty lists omitted (same omit-empty contract).
- `electron/engine/history.ts` — `locked_name` + `settings_confirmed` columns (CREATE TABLE + PRAGMA migration), `rowToMuseJob`, `recordMuseJob`, `setMuseJobLocked` enforces the checklist.
- `electron/preload.ts` — `museSetLocked` passes the new args through.
- `electron/ipc.ts` — `mw:muse-set-locked` throws a plain-Indonesian error when the checklist is incomplete; `mw:muse-send-continuation` requires `lockedName` and gathers `previousThumbnails`; 3 `recordMuseJob` call sites pass the new fields.
- `src/pages/MuseResultsPage.tsx` — checklist panel, recipe box + numbering, locked-name badges, "resep" copy.
- `package.json` — version 0.17.0 + `test:e2e-phase17` script.
- `muse-hook/kirim-ke-muse-blueprint-template.md` — "Resep Video" section (was "Continuations").
- `muse-hook/kirim-ke-muse-hook-setup.md` — recipe + thumbnail rules.
- `tests/unit.test.mjs` — 3 new tests (name options, thumbnail brief, recipe job).
- `tests/electron-runner/main.js` — Phase 16 lock test rewritten as Phase 17 checklist test.
- `tests/e2e-phase17.mjs` — NEW self-contained E2E: seeds a Phase-16-schema DB (exercises the boot migration), spawns the app on its own `--user-data-dir`, drives the lock checklist + recipe UI through CDP, kills the app.

Live hook docs (outside the repo, same content as the `muse-hook/` copies):
- `~/workspace/goals/mw-metadata-desktop/files/kirim-ke-muse-blueprint-template.md`
- `~/workspace/goals/mw-metadata-desktop/files/kirim-ke-muse-hook-setup.md`

## Tests

- Typecheck (app + electron): exit 0. Full `npm run build`: exit 0, version 0.17.0.
- **Unit: 50/50** (47 old + 3 new).
- **Harness (`npm test`): 42/42** — incl. "muse jobs Phase 17: lock checklist, unlock clears, thread delete".
- **E2E Phase 17 (`test:e2e-phase17`): 12/12** — seeded thread loads, recipe renders "Video ke-1", checklist shows 3 names, save disabled until name + tick, badge "Terkunci · BASSLINE MIDNIGHT", next recipe box "Resep video ke-2", zero console errors. Two test bugs fixed during the run (both in the test, not the app): `innerText` returns CSS-uppercased labels in caps, and the script's first version didn't wait for the spawned app to exit, so the next run attached CDP to the stale app.
- **Main E2E (`test:e2e`): 81/84.** The 3 failures are all Downloader — `DownloaderError: yt-dlp finished but no file was produced` in the app log, the known VM YouTube-egress flakiness with the same signature as Phase 15/16. No downloader code was touched in this phase; zero console errors in the run.

## Notes / not built

- **No Worker redeploy needed** — the recipe job carries everything (locked name + previous briefs); the bell stores any job by jobId.
- Thumbnail image in the Hasil Muse tab itself is NOT in this phase (chat + brief only). If the user wants it in-app later, that's a new transport (large base64 in the result or an image host) — Phase 18.
- The per-blueprint progress checklist, Downloader duration verification, Hasil Muse badge/toast/search, and source-thumbnail preview from the old held-out list are still untouched — this phase's checklist is only the lock gate, not the full launch checklist.
- Push: NOT done — waiting for "gas push".

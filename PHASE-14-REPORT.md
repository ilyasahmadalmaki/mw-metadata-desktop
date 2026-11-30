# PHASE 14 REPORT — BRINGAS METADATA (v0.14.0)

**Version:** 0.14.0 (from 0.13.0)
**Date:** 2026-11-30
**Feature:** “Kirim ke Muse” — one click sends the loaded video's metadata to
Muse. No manual copy-paste: the app rings a Cloudflare Worker bell first,
then sends the metadata JSON file to the user's Telegram bot. Muse watches
the bell and turns the click into a channel-clone blueprint.

## 1. How it works (the whole loop)

```
Video page / Search page                Cloudflare Worker "hydra-bell"
  [Kirim ke Muse]  ──POST /ring──────►  checks x-bell-key, stores
  (job JSON)                             job:<jobId>, updates `latest`
        │                                (Muse's hook watches /latest)
        └──POST sendDocument──────────► Telegram bot → user's chat
            metadata-<videoId>.json         (file + caption, ≤1024 chars)
```

Send order is contractual: **Worker first, Telegram second.** If the bell
fails, the send aborts and nothing goes to Telegram. If the bell rang but
Telegram failed, the result is a **partial success** — the job still
reaches Muse through the bell, and the UI says so in amber.

Muse's side of the loop (hook + blueprint) is separate work, not in this
repo: the hook watches the bell, fetches the job, builds the blueprint.

## 2. The job JSON contract (exact)

```json
{
  "jobId": "muse-<videoId>-<yyyymmddHHMMSS>",
  "app": "bringas-metadata",
  "appVersion": "0.14.0",
  "createdAt": "<ISO timestamp>",
  "source": "video-page | search-page",
  "video": {
    "videoId": "<id>",
    "url": "https://youtu.be/<id>",
    "title": "...",
    "description": "...",
    "tags": ["..."],
    "categoryId": "10",
    "category": "Music",
    "defaultLanguage": "en",
    "defaultAudioLanguage": "en",
    "publishedAt": "<ISO>",
    "duration": "PT5M32S",
    "durationSeconds": 332,
    "viewCount": "12345",
    "likeCount": "678",
    "commentCount": "90",
    "thumbnails": [{ "url": "...", "width": 1280, "height": 720 }],
    "channelId": "UC...",
    "channelTitle": "...",
    "localizations": [{ "code": "id", "languageName": "Indonesian / Indonesia", "title": "...", "description": "..." }]
  }
}
```

Rules the builder follows (`electron/engine/museSend.ts`):

- Built in main from the existing `VideoSummary` type — no parallel shape.
- Any field the engine did not return (null / empty string / empty array)
  is **omitted entirely**, never null-filled. A bare summary yields only
  `videoId` + `url` in `video` (covered by a unit test).
- Counts stay **strings** — that is the form the engine (and YouTube's API)
  returns them in.
- `durationSeconds` is parsed from `durationIso` with the existing
  `durationSeconds()` helper from `dna.ts`.
- Thumbnails are highest-first (maxres → standard → high → medium →
  default). Width/height are YouTube's **fixed sizes per variant**
  (default 120×90, medium 320×180, high 480×360, standard 640×480,
  maxres 1280×720) — the engine returns URLs only.
- `jobId` timestamp is UTC (`yyyymmddHHMMSS`); `createdAt` is ISO.
- `appVersion` comes from `app.getVersion()` (package.json), not a
  hardcoded string.
- Telegram caption is `title + URL + jobId`, truncated to 1024 chars
  (the Bot API cap). The jobId also lives inside the JSON file itself,
  so a truncated caption never loses the correlation id.

## 3. Files created / modified

Created:

- `electron/engine/museSend.ts` — job builder + sender (pure, no Electron
  imports; `fetch` injectable for tests). Timeouts: Worker 15 s, Telegram
  30 s. Telegram error text is scrubbed of the bot token before return.
- `src/components/MuseSendButton.tsx` — one shared button for the Video
  page and the Search page's rows. Disabled + hint when any of the four
  settings is missing; disabled while sending; inline status green (full
  success) / amber (bell rang, Telegram failed) / red (error).
- `worker/bell.mjs` — pure bell handlers, importable by `node --test`
  (no Workers runtime needed).
- `worker/worker.js` — thin Workers entrypoint adapter (`env.BELL_KV`).
- `worker/wrangler.toml` — name `hydra-bell`, KV binding placeholder
  (user fills the id), `BELL_KEY` documented as a secret only.
- `worker/DEPLOY.md` — dashboard steps (create Worker → paste both files
  → create KV → bind → add `BELL_KEY` secret → deploy → curl tests) plus
  the wrangler CLI alternative.
- `PHASE-14-REPORT.md` (this file)

Modified:

- `package.json` — version 0.13.0 → 0.14.0.
- `shared/mwApi.ts` — 4 optional `AppSettings` fields
  (`museTelegramBotToken`, `museTelegramChatId`, `museBellWorkerUrl`,
  `museBellKey`), `MuseJob` / `MuseSendResult` / `MuseSendSource` types,
  `MwApi.museSend()`.
- `electron/ipc.ts` — settings whitelist for the 4 fields (trimmed;
  Worker URL trailing slashes stripped), `mw:muse-send` handler.
- `electron/preload.ts` — `museSend` bridge.
- `src/pages/VideoPage.tsx` — button next to `ExportBar` when a video
  result is loaded (source `video-page`).
- `src/pages/SearchPage.tsx` + `src/components/VideoTable.tsx` — per-row
  compact button (source `search-page`); Bulk page rows unchanged.
- `src/pages/SettingsPage.tsx` — “Kirim ke Muse” section: password-type
  inputs for token + bell key, plain text for chat ID + Worker URL, one
  Save button for the section.
- `tests/unit.test.mjs` — 9 new tests (33 total).
- `tests/electron-runner/main.js` — 3 new museSend tests (40 total).
- `tests/e2e.mjs` — 4 new checks (70 total).
- `README.md` — one-line pointer to this report.

Not touched: the metadata engine, the proxy / no-personal-API-key rule
(Option A untouched), `bin/win` binaries, `electron-builder.yml`.

## 4. Settings & secrets

- The four settings are **optional** (empty = not configured) and live
  only in `settings.json` under the app's userData folder. They are never
  written to exports, logs, or git.
- The renderer only reads them to decide whether the button is enabled.
  The token and bell key are sent by the **main process only**: the token
  inside the Telegram request URL (as the Bot API requires) and the bell
  key as the `x-bell-key` header. Neither appears in any error message
  (Telegram error text is token-scrubbed in `museSend.ts`).
- The Worker only accepts `POST /ring` with the correct `x-bell-key`
  (else 401). `GET /latest` and `GET /job/:id` are public by design —
  they carry YouTube metadata (already public) and no secret.
- The bell key must be a long random string, set as a Worker **secret**
  (`wrangler secret put BELL_KEY` or dashboard Variables and Secrets),
  never in `wrangler.toml`.

## 5. Tests

- `npm run typecheck` — exit 0.
- `npm run build` — exit 0.
- Unit: **33/33** (`npm run test:unit`). New coverage: job-JSON builder
  (exact fields, omission of missing fields, jobId format), Telegram
  multipart construction with a mock fetch (fields, filename
  `metadata-<videoId>.json`, caption truncation, no real token asserted —
  only test fakes), Worker handlers (ring auth 401/ok, latest pointer,
  job fetch 404/ok), send order (bell failure aborts before Telegram;
  Telegram failure after a ring is a partial success).
- Electron harness: **40/40** (`npm run test:electron`, under Xvfb).
  Previous 37 all pass; 3 new museSend tests pass (builder + both send
  paths, mock fetch). Note: the harness exercises the `museSend` engine
  module, not the `mw:muse-send` IPC handler itself — the harness spins
  up no `BrowserWindow`, so handler wiring is covered by typecheck +
  the e2e UI checks below, and by the real click test on the user's PC.
- E2E: **68/71 checks** (`tests/e2e.mjs`, one run against the v0.14.0
  build). All 4 new Phase 14 checks passed (button disabled + hint on
  the Video page without settings; per-row button on Search; Settings
  section + password fields). The 3 failures are all live-YouTube calls
  in the Downloader section, and they are the **known VM bot-wall
  flakiness, not regressions**: the app log shows `mw:download-info`
  failing with YouTube's *“Sign in to confirm you're not a bot”* for the
  search-result video (rFZHOHl-L8A) and `mw:download-start` finishing
  with no file produced — the same two checks that failed in Phase 13
  runs 2–3 for the same reason, plus “search result loads its video
  info”, which failed in all three Phase 13 runs. Phase 14 touches
  nothing in the downloader engine, the proxy, or the YouTube API path;
  the Rick Astley fetchInfo in this same run passed, so the wall is
  intermittent per request, exactly as in Phase 13. “Zero console
  errors” passed.

## 6. What is UNPROVEN on the user's Windows PC

VM pass ≠ Windows proof. All of this still needs the real click test on
the user's PC:

- The real round-trip: button → Worker bell (deployed on the user's
  Cloudflare account) → Telegram bot (user's bot + chat) → Muse picks
  the job up. The VM tests only ever hit **mock** fetches and a fake
  in-memory KV — no real Worker and no real Telegram send have happened.
- The deployed Worker itself (KV binding, `BELL_KEY` secret, workers.dev
  URL) — untested until the user deploys it and curls `/ring` + `/latest`
  per `worker/DEPLOY.md`.
- Settings persistence of the four new fields on Windows
  (`%APPDATA%\mw-metadata-desktop\settings.json`).
- The NSIS installer build (`npm run dist:win`) for v0.14.0 — not run
  here (the VM has no Windows packaging path); the portable/NSIS build
  is the user's step.
- The Search-page per-row button on a real 1920×1080 @ 150% display
  (the table column grows by one button per row — verified in the VM
  e2e only by button presence, not by visual layout).

## 7. What the user still has to do

1. **Create the Telegram bot** — @BotFather → `/newbot` → copy the token.
   Get your chat ID (message the bot once, then read it from
   `https://api.telegram.org/bot<TOKEN>/getUpdates`, or ask
   @userinfobot).
2. **Deploy the Worker** — follow `worker/DEPLOY.md` (dashboard or
   wrangler): create KV namespace `BELL_KV`, bind it, set the `BELL_KEY`
   secret, deploy, copy the `https://hydra-bell.<you>.workers.dev` URL,
   and run the curl tests (ring must answer `{"ok":true}`, wrong key
   must answer 401).
3. **Fill the four settings** — BRINGAS METADATA → Settings →
   “Kirim ke Muse”: bot token, chat ID, Worker URL, bell key → Save.
4. **Pull + build + install** — pull `main`, then on the Windows PC:
   `npm ci` → `npm run build` → `npm run dist:win` (or `dist:win-portable`).
   History + DNA snapshots carry over automatically (same userData
   folder). This push is **not** an install — the new version only lands
   on the PC after this step.
5. **End-to-end click test** — scrape any video → click **Kirim ke Muse**
   → the status under the button must go green, the file must appear in
   the Telegram chat, and Muse must answer with the blueprint. If the
   status goes amber, the job still reached Muse via the bell; if red,
   check the Worker URL / bell key first (the error text says which leg
   failed).

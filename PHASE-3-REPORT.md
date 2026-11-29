# Phase 3 Report — Engine Integration (v0.3.0)

Date: 2026-11-29. Status: **COMPLETE, verified against the live proxy.**
Decision in force: **Option A** — author's proxy (`ytapi.apps.mattw.io`, key `foo1`).

## 1. What was implemented

### Engine (TypeScript ports of the original, in `electron/engine/`)
- **`input.ts`** — port of `js/shared.js`: `determineInput` (same regexes, same
  check order: video → playlist → channel id → user → handle → custom),
  `isValidVideoId`/`isValidChannelId` (same unanchored regexes, quirks kept),
  `parseQuery`, ISO 8601 duration parsing + `formatDuration` (same output
  shape: `1h 2m 3s`, `0s` when empty), `sortObject`, `safeFileName`, `idx`,
  like-ratio `normalizeRatio`, 50-item chunking.
- **`translators.ts`** — port of `js/translators.js` lookups: YouTube video
  categories (all 32), ISO 639-1 languages (all 187 incl. the original's
  duplicate `nl`/`ro` entries — first match wins, like the original),
  ISO 3166-1 alpha-2 countries (all 249), `bcp47Lookup` + `formatBcp47`
  ("Language / Country").
- **`youtubeApi.ts`** — port of `js/youtube-api-v3.js`: GET through the proxy
  with `key=foo1` + `quotaUser` (40-char random id, persisted in
  `userData/engine-state.json` — the desktop equivalent of the original's
  `localStorage.tempId`), 5 s timeout, 600 ms pacing between calls
  (`apiNextPageMs`), structured `ApiError` preserving YouTube's `reason`
  (incl. `quotaExceeded`), and `resolve_url` for @handle / /user/ / /c/.
- **`parts.ts`** — the original `partMap` lists + titles: video 10 parts,
  channel 7, playlist 4, bulk/search videos 9 (no `player`), plus the
  per-part found/missing computation.
- **`services.ts`** — the Normal / Bulk / Search data flows, minus DOM:
  - *Normal*: resolve vanities via `resolve_url`, then `videos.list` /
    `channels.list` / `playlists.list` with the original part strings.
    Returns the raw item, a normalized summary (title, counts, duration,
    category + language names, thumbnails), per-part status, and a structured
    error. Nothing found → `not_found` ("looked like a video but nothing came
    back…").
  - *Bulk*: parse lines → resolve vanities → `channels.list` batches of 50
    (uploads playlists collected) → optional created-playlists expansion →
    `playlists.list` + `playlistItems.list` pagination → `videos.list`
    batches of 50. Progress events per phase, cancel via AbortController
    (returns partial results), retry-failed = re-run the unavailable lines,
    unavailable = requested ids never returned, aggregates (tags, geotags,
    links, upload frequency).
  - *Search*: `search.list` (part `id`, max 5 pages × 50, same filters as the
    original: order, safe search, duration, timeframe/custom dates, relevance
    language, live/CC/HD/3D/paid toggles), then `videos.list` batches.
  - *Cooldowns enforced in main*: Normal 3 s, Bulk/Search 15 s, exactly like
    the original submit cooldowns; violations return a `cooldown` error with
    `retryAfterMs` instead of silently queuing.

### IPC (`shared/mwApi.ts`, `electron/preload.ts`, `electron/ipc.ts`)
- New bridge calls: `metadataLookup`, `metadataBulk` (+ `metadataBulkCancel`),
  `metadataSearch` (+ `metadataSearchCancel`), `onBulkProgress` subscription.
  Bulk jobs run in main; progress is pushed to the renderer; cancel aborts
  the job and returns partial results. One search at a time (a new search
  cancels the previous one).

### Renderer (5 pages wired to real data)
- **Video**: Overview (thumbnail, title, channel, publish date, Views/Likes/
  Comments/Duration stat cards, category + language names, tags, description),
  Metadata (per-part found/missing), Thumbnails (all variants + Google Lens
  links), Raw JSON (pretty + copy). Dislike counts: not shown — YouTube
  removed them 2021-12-13, as the original notes.
- **Channel**: avatar, title, custom URL, created date, Subscribers/Videos/
  Views, country name, uploads playlist, "Inspect in Bulk Scraper" button.
- **Playlist**: thumbnail, title, owner, created date, item count, privacy,
  "Expand in Bulk Scraper" button.
- **Bulk**: textarea (one URL per line), created-playlists checkbox, progress
  bar with phase + counts, cancel, retry-failed, results table, unavailable
  list, tags/geotags/links/upload-frequency aggregates.
- **Search**: keyword + all original filters (sort, safe search, duration,
  timeframe incl. custom dates, relevance language, live/CC/HD/3D/paid, pages
  1–5), progress, results table + aggregates.
- Shared components: `Fields` (missing values render as "Not provided by
  YouTube", never as zero), `PartStatusList`, `RawJson`, `VideoTable`,
  `AggregatesView`.

## 2. Files created / modified
- `electron/engine/{types,input,translators,youtubeApi,parts,services}.ts` — new.
- `shared/mwApi.ts`, `electron/preload.ts`, `electron/ipc.ts` — metadata IPC.
- `src/components/{Fields,RawJson,PartStatusList,VideoTable,Aggregates}.tsx` — new.
- `src/pages/{Video,Channel,Playlist,Bulk,Search}Page.tsx` — rewired to live IPC.
- `src/lib/store.ts` — `bulkPrefill` (channel/playlist pages hand off to Bulk).
- `package.json` — version 0.3.0; `build:electron` now compiles `electron/engine/*.ts`.
- Original engine untouched: `youtube-metadata-original/` was only read, never
  executed, moved, or modified.

## 3. Tests run
- `npm run typecheck` — pass. `npm run build` — pass.
- **Input-parsing unit check** (compiled engine, Node): 12 cases — youtu.be,
  watch with params, Shorts, bare id, playlist URL + `UU…` id, channel URL,
  @handle, /user/, /c/, garbage, `aaaaaaaaaaa` — all classified correctly;
  `formatDuration`: `PT1H2M3S` → `1h 2m 3s`, `PT3M33S` → `3m 33s`.
- **Live smoke test** (production build, Xvfb, CDP, real proxy calls):
  - UI video lookup `dQw4w9WgXcQ`: title, **1,842,193,735 views**,
    **19,523,331 likes**, **2,462,844 comments**, 3m 34s, Music (id 10),
    en — English. Screenshot verified.
  - Invalid id `aaaaaaaaaaa`: `not_found`, clear message. (Private/deleted
    videos take the same path — the API returns no items for them either.)
  - Channel `@Google`: found, 14,700,000 subscribers, 2,801 videos,
    6/7 parts (one part genuinely absent for this channel — shown as missing).
  - Playlist (Google uploads `UUK8sQmJBp8GCxrOtXWBpyEA`): found, "Uploads from
    Google", 2,802 items, 4/4 parts.
  - Bulk A (2 valid + 1 duplicate + 1 invalid): 2 videos (Rick Astley, PSY
    Gangnam Style), unavailable = [`aaaaaaaaaaa`], tags aggregate correct.
  - Bulk B (Rick Astley channel expansion): **444 videos**, 1 channel,
    1 playlist, 0 unavailable, 87 months of upload frequency.
  - Search "lofi hip hop radio", 1 page: 50 videos, 1,000,000 total matches.
  - Zero console errors / exceptions across all runs.

## 4. Errors encountered and fixed
- **Playlist test first appeared to fail** (`found: false`, 0/0 parts): the
  test script called the playlist lookup immediately after the channel lookup
  and hit the 3 s Normal cooldown. Re-tested with proper spacing — playlist
  works (see §3). The cooldown error itself is correct behavior.
- **Search progress filter bug** (renderer): the progress subscription checked
  a job-id ref that search never sets, so no progress events arrived. Fixed
  to filter on the `search-` job-id prefix.
- **Unused `useRef` import** flagged by typecheck; removed.
- `ApiError` gained a `retryAfterMs` field so cooldown errors carry it through
  the bridge; `checkCooldown` now throws the real `ApiError`.

## 5. Known limitations / deferred
- **ISO 639-2 three-letter codes** are not in the ported tables (original maps
  them too). A 3-letter language code falls back to showing the raw code.
  Two-letter codes (what YouTube returns in practice) all resolve.
- **Private-video case not tested with a real private id** (none known); it
  shares the `not_found` path with invalid/deleted ids, which is tested.
- Thumbnail image in the first video screenshot rendered as a broken icon at
  capture time; the URL itself returns HTTP 200 (65 KB) — slow first load in
  the VM, not a bad URL.
- Export (JSON/CSV/ZIP), History (SQLite), Thumbnails/Archive/API explorers
  remain Phase 4. Dashboard stats still show "—" until History lands.

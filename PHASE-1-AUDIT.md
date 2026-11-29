# MW Metadata Desktop — PHASE 1 AUDIT

**Date:** 2026-11-29
**Source audited:** https://github.com/mattwright324/youtube-metadata
**Commit:** `5b472aa31b522ae3c97a78b9d15c5ce4643b3262` ("Merge pull request #212 from mattwright324/develop")
**Method:** read-only inspection of the repository files. No code was executed, built, or installed.
No ZIP file was attached to the request or found in the workspace, so the audit was performed
on the identical source obtained from the GitHub URL the user supplied.

---

## 0. HEADLINE FINDING — READ THIS FIRST

**MW Metadata is NOT a scraper. It is a client-side front-end for the official YouTube Data API v3.**

There is no HTML scraping of youtube.com anywhere in the codebase. Every piece of metadata
comes from YouTube Data API v3 calls. This changes the integration plan in one decisive way:

- The live site does **not** call `googleapis.com` directly. It calls the author's own proxy,
  `https://ytapi.apps.mattw.io/v3/`, with a placeholder key `"foo1"` (`js/youtube-api-v3.js`).
  The author's key and quota live behind that proxy (see `PRIVACY.md`, "My API Proxy Service",
  repo `mattwright324/youtube-api-proxy`).
- `BUILD.md` states that a self-hosted copy **must** point the base URL back to
  `https://www.googleapis.com/youtube/v3/` and supply **its own YouTube API key**.
- The project brief's Rule 2 ("Do NOT create or require a personal YouTube Data API key")
  **cannot be satisfied and keep the original engine at the same time** unless one of these is true:
  1. the desktop app keeps calling the author's proxy (uses someone else's key/quota, no guarantee
     it stays up, allows desktop clients, or tolerates bulk traffic), or
  2. the user self-hosts `youtube-api-proxy` with their own key (still a key, just hidden behind
     their own server), or
  3. a different data source is built (that would violate Rule 3 — "do not replace the original
     scraping mechanism with an independently developed YouTube API implementation" — because
     the original mechanism *is* the YouTube API).

**Decision required before Phase 2.** See §8. No implementation work should start until this is settled.

A second, smaller contradiction: the brief calls Filmot/Wayback "original functionality to
integrate", but Filmot calls in the original are **hostname-gated to `localhost` and `mattw.io`**
(`js/youtube-metadata.js` `attemptLoadFilmot`, `js/youtube-metadata-bulk.js` `handleUnavailableVideos`).
From a desktop app they will refuse to run as written, and the Filmot API key is hard-coded in
the public repo (`md5paNgdbaeudounjp39`). Using it from another app without the author's/Filmot's
permission is not a safe assumption.

---

## 1. Repository architecture analysis

### 1.1 What it actually is

A **static website** hosted on GitHub Pages (Jekyll). There is:

- **No `package.json`, no Node.js, no build step, no backend, no tests, no server code.**
- Build tooling is only Ruby + Jekyll + the `github-pages` gem (`Gemfile`: one line, `gem 'github-pages'`).
- `_config.yml` is 3 lines (encoding, exclude, GitHub URL).
- `BUILD.md`: `git clone` → `gem install jekyll bundler` → `bundle install` → `bundle exec jekyll serve`
  → http://localhost:4000.

### 1.2 File inventory (29 files, ~1.4 MB total)

| Path | Role |
|---|---|
| `index.html` | Normal page: single video / playlist / channel lookup |
| `bulk.html` | Bulk page: many URLs, playlists, whole channels |
| `search.html` | Search page: keyword search → bulk-style results |
| `_layouts/default.html` | Shared shell: nav (Normal / Bulk / Search), dark-mode toggle, footer |
| `_includes/formats.html` | Accepted URL/ID formats list |
| `_includes/form_controls.html` | Search filters (timeframe, sort, language, safe search, duration, page limit, live/CC/HQ/3D/paid) |
| `js/youtube-api-v3.js` | API transport: base URL, key, `quotaUser`, `youtube.ajax(type, data)` |
| `js/youtube-metadata.js` | Normal page logic (~1,900 lines) |
| `js/youtube-metadata-bulk.js` | Bulk page logic (~2,800 lines) |
| `js/youtube-metadata-search.js` | Search page logic (~2,400 lines, shares bulk's table/aggregate code) |
| `js/shared.js` | URL/ID parsing, validation, duration/format helpers |
| `js/translators.js` | Static lookup tables: ISO 639 languages, ISO 3166 countries, BCP 47, YouTube categories |
| `js/youtube-metadata-examples.js` | Example data: ~1,000+ video IDs, ~35 channel URLs, ~100 US-gov `/user/` URLs |
| `css/youtube-metadata.css`, `css/export.user.css` | Styling |
| `img/` | icon, readme screenshot, "developed with YouTube" badge |
| `README.md`, `BUILD.md`, `CONTRIBUTING.md`, `TERMS.md`, `PRIVACY.md`, `LICENSE` | Docs; **MIT License, © 2020 Matthew Wright** |
| `Gemfile`, `_config.yml`, `.gitignore` | Jekyll scaffolding |

### 1.3 Runtime model (original)

Browser page → jQuery `$.ajax` GET → author's proxy `ytapi.apps.mattw.io` → YouTube Data API v3.
All state lives in the page (JS variables) and `localStorage` (only a random `tempId` and
submit-cooldown timestamps). No database, no history store, no user accounts, no login.

### 1.4 UI model (original)

Bootstrap 5 dark theme, three pages, no router. Results are rendered as:
- per-"part" sections with a good/bad/unknown status icon (Normal page), raw JSON per part
  (highlight.js), plus human-readable interpretation paragraphs ("postProcess" functions);
- DataTables tables with column picker (Bulk/Search pages);
- an ApexCharts heatmap (upload frequency by weekday × hour, timezone-shiftable);
- aggregate tables: Tags, Geotags, Links, Other.

---

## 2. Original engine dependency map

### 2.1 The 7 JS modules (real structure — matches the brief's list, with corrections)

| Module | Size / nature | What it does | Reusable as-is? |
|---|---|---|---|
| `youtube-api-v3.js` | ~70 lines | `youtube.ajax(type, data)`: GET `baseUrl + type` with `key` + `quotaUser=tempId`; 5 s timeout; `setBaseUrl` / `setDefaultKey` / `setKey` | **Yes — the transport.** Needs a Node/`fetch` adapter (it uses jQuery `$.ajax` and `localStorage`). Base URL + key are the Phase-2 decision. |
| `shared.js` | ~130 lines | `determineInput()` (regexes for video/playlist/channel/handle/user/custom), `isValidVideoId` / `isValidChannelId`, `parseQuery`, `formatDuration`, `sortObject`, `safeFileName`, `idx` (safe nested get) | **Yes — pure logic, no DOM.** Cleanest module to port verbatim. |
| `translators.js` | Very large, data-only | ISO 639-1/2 language table, ISO 3166 country table, BCP 47 lookup, YouTube category lookup (`ytCategory.lookup`, `bcp47.lookup`, `iso3166.lookup` / `.codes`) | **Yes — data tables.** Port as data/TS, or keep as a JS data module. |
| `youtube-metadata.js` | ~1,900 lines | Normal page: `partMap` (video/channel/playlist × part → title + postProcess renderer), `submit()` dispatcher, Filmot, Wayback CDX, export/import ZIP, share link, 3 s submit cooldown | **Logic yes, rendering no.** `partMap` part lists + postProcess *interpretations* are the valuable IP. All postProcess code writes directly into jQuery DOM (`$("#video-section #snippet")`) — must be split into data-interpretation vs. rendering. |
| `youtube-metadata-bulk.js` | ~2,800 lines | Bulk pipeline (`processFromParsed` chain), channel vanity resolution, channel → uploads/created playlists → playlistItems → videos, unavailable/Filmot check, DataTables columns, tag/geotag/link aggregates, upload-frequency chart, CSV + ZIP export/import | **Pipeline yes, UI no.** The staged promise chain and the `loadVideo` row/CSV builder are the engine. DataTables/ApexCharts rendering stays behind. |
| `youtube-metadata-search.js` | ~2,400 lines | Same bulk tables/aggregates as bulk.js (duplicated code), plus `processSearch()` building search params and `handleSearch()` paging | **Mostly duplicate of bulk.js.** In the desktop app this duplication must be merged: one shared bulk pipeline, search as a different *source* of video IDs. |
| `youtube-metadata-examples.js` | Data-only | `EXAMPLE_VIDEOS` (~1,000+ IDs), `EXAMPLE_BULK` (channels + US-gov users) | **Yes — trivial.** Random-example picker for the input placeholder. |

### 2.2 Third-party CDN dependencies (all pinned, loaded in `_layouts/default.html`)

jQuery 3.7.1 · Bootstrap 5.3.3 + Bootstrap Icons 1.11.3 · bootstrap-multiselect 1.1.0 ·
DataTables 2.2.1 · highlight.js 11.9.0 · ApexCharts 3.53.0 · Clipboard.js 2.0.11 ·
FileSaver 2.0.5 · JSZip 3.10.1 + JSZipUtils 0.1.0 · Moment.js 2.30.1 · XRegExp 5.1.1 ·
Plausible analytics (`plausible.io`, privacy-friendly, no cookies).

**Desktop implication:** none of these are npm dependencies today. In Electron they become npm
packages (or are dropped: Moment → native `Intl`/dayjs, DataTables → React table, ApexCharts →
keep or replace with a React chart, JSZip → keep, FileSaver → Electron `dialog` + `fs`).
jQuery/Bootstrap themselves are **not** ported — React + Tailwind replace them; only the logic
above the DOM is kept.

### 2.3 API endpoints used (all through `youtube.ajax`, i.e. through the proxy base URL)

| Endpoint | Used by | Parts / params | Batching |
|---|---|---|---|
| `videos.list` | Normal, Bulk, Search | Normal: all 10 video parts (see §3). Bulk/Search: `snippet,statistics,recordingDetails,status,liveStreamingDetails,localizations,contentDetails,topicDetails,paidProductPlacementDetails` | 50 IDs/call |
| `channels.list` | Normal, Bulk, Search | `snippet,statistics,brandingSettings,contentDetails,localizations,status,topicDetails` (+ `id` on Normal) | 50 IDs/call |
| `playlists.list` | Normal, Bulk | Normal: `snippet,status,localizations,contentDetails`. Bulk (created playlists + names): same 4 parts | 50/page, paginated |
| `playlistItems.list` | Bulk | `snippet` only, 50/page, paginated | per playlist |
| `search.list` | Search only | `part=id, type=video`, `q`, `order`, `safeSearch`, `publishedAfter/Before`, `relevanceLanguage`, `eventType=live`, `videoLicense=creativeCommon`, `videoDefinition=high`, `videoDimension=3d`, `videoPaidProductPlacement=true` | max 5 pages × 50 = 250 results |
| `GET https://ytapi.apps.mattw.io/v1/resolve_url?url=…` | Normal, Bulk | Resolves `@handle`, `/c/…`, `/user/…`, bare custom URLs → `channelId` | 1/call, 600 ms spacing |
| `GET https://filmot.com/api/getvideos?key=…&id=…&flags=1` | Normal, Bulk (unavailable only) | Archived title/channel/description/duration for dead videos | 1 (Normal) / 100 IDs (Bulk) |
| `GET https://web.archive.org/cdx/search/cdx? …` (via `https://cors.apps.mattw.io/`) | Normal | 16 URL patterns for `i.ytimg.com/vi…`, `vi_webp`, `sb` storyboards, etc.; `collapse=digest`, `filter=statuscode:200`, `mimetype=image/jpeg`, `output=json` | sequential, one pattern at a time |
| `GET https://maps.googleapis.com/maps/api/staticmap?key=AIzaSyAa-…` | Normal (geolocation) | Static map image for `recordingDetails.location` | per video with coords |
| `GET https://img.youtube.com/vi/{id}/{0,hq1,hq2,hq3}.jpg` | Normal | 4 thumbnails, each linked to Google Lens reverse image search | direct image URLs |

**Quota costs (Google-published, standard):** `videos/channels/playlists/playlistItems.list` = 1 unit
each; `search.list` = **100 units per call** (so one full 5-page search = 500 units). A new
Google Cloud project's default quota is 10,000 units/day (BUILD.md) — i.e. ~20 full searches/day
on a fresh key, or ~10,000 single-video lookups. Bulk channel expansion is quota-cheap per call
but call-heavy (one call per 50 items per stage, plus pagination).

---

## 3. Scraping mechanism explanation

**There is no scraping mechanism.** Correction to the brief's framing:

1. **Input parsing (local, no network):** `shared.determineInput()` regex-matches the input
   against video / playlist / channel-ID / handle / user / custom-URL patterns, in that order.
   Bare 11-char strings are treated as video IDs; `UU/PL/…` prefixes as playlists; `UC…` as channels.
   Validity is pattern-checked (`isValidVideoId`, `isValidChannelId`).
2. **Vanity resolution (proxy):** `@handle`, `/c/`, `/user/`, bare names are resolved to a channel
   ID via the author's `resolve_url` proxy endpoint — not by fetching youtube.com HTML.
3. **Metadata (YouTube Data API v3 via proxy):** `youtube.ajax()` issues a GET with
   `key=foo1` + `quotaUser=<random 40-char tempId persisted in localStorage>`, 5 s timeout.
   The proxy performs the real API call with the author's key.
4. **Normal page parts requested:**
   - Video (10): `snippet, statistics, recordingDetails, status, liveStreamingDetails,
     localizations, contentDetails, paidProductPlacementDetails, player, topicDetails`
     (unavailable: `fileDetails, processingDetails, suggestions`; `dislikeCount` gone since 2021-12-13,
     code notes Return YouTube Dislike as an option but the RYD call is commented out).
   - Channel (7): `snippet, statistics, brandingSettings, contentDetails, localizations, status, topicDetails`
     (unavailable: `auditDetails, contentOwnerDetails`).
   - Playlist (4): `snippet, status, localizations, contentDetails`.
   Each returned part is shown twice: raw JSON (highlight.js) + an interpreted paragraph
   (e.g. category ID → name, BCP 47 → language/country name, like/dislike ratio normalisation,
   recording-vs-publish gap, region allow/block lists with country names, subscriber benefit
   tier graphite→diamond, livestream schedule vs. actual deltas).
5. **Bulk pipeline (staged, sequential):** parse inputs → resolve vanities → `channels.list`
   (collect uploads-playlist IDs) → [optional] created playlists → playlist names →
   `playlistItems.list` (collect video IDs; videos without `videoOwnerChannelId` marked
   unavailable) → `videos.list` in 50s → re-fetch channels seen in results → mark IDs that
   never came back as unavailable → aggregates. **600 ms pause between every paged call**
   (`apiNextPageMs`), 15 s submit cooldown, no retry, no cancel.
6. **Archive fallbacks (Normal page only):** Filmot for dead videos; Wayback CDX for archived
   thumbnails/storyboards; "More" links to Google, Archive.org (incl. direct video wayback
   headers), Filmot, GhostArchive, Hobune, SocialBlade (channels).
7. **Thumbnails:** `snippet.thumbnails` variants (default/medium/high/maxres) + the four
   `img.youtube.com/vi/{id}/…` images with Google Lens reverse-search links.
8. **Rate-limit behaviour in the original:** client-side only — 3 s (Normal) / 15 s (Bulk/Search)
   submit cooldowns persisted in `localStorage`, 600 ms inter-call delay. Quota errors surface
   as a dedicated "Quota Exceeded" panel (checks `error.errors[0].reason === "quotaExceeded"`).
   There is no exponential backoff, no retry, no queue persistence.

---

## 4. Complete feature inventory

### 4.1 Normal page (`index.html` + `youtube-metadata.js`)

- Single input: video / playlist / channel URL or bare ID; `@handle`, `/user/`, `/c/` supported.
- Auto-fetches the author channel when a video/playlist is submitted (`mayHideOthers` logic).
- Per-part status (found / missing) + raw JSON per part + human interpretation (see §3.4).
- Thumbnails tab: 4 thumbs + Google Lens reverse search per thumb.
- "More" links: Google / Archive.org / Filmot / GhostArchive / Hobune / SocialBlade.
- Filmot archive panel for unavailable videos (hostname-gated, §0).
- Wayback CDX panel: archived thumbnails + storyboard thumbs, hide-older toggle, copy-visible-links.
- Geolocation: Google Static Map image + Google Maps link when `recordingDetails.location` exists.
- Export ZIP: `about.txt`, `video.json`, `playlist.json`, `channel.json`, `filmot.json`,
  thumbnails fetched via the author's CORS proxy and embedded as PNGs.
- Import ZIP (drag-and-drop or file picker): re-renders `video/playlist/channel.json` from an export.
- Share link (`?url=…&submit=true`), random example video prefilled, dark/light toggle.
- Distinguishes missing parts from empty values (good/bad/unknown icons + "does not have X" text).

### 4.2 Bulk page (`bulk.html` + `youtube-metadata-bulk.js`)

- Multi-input: comma/whitespace-separated list of videos, playlists, channels.
- Channel expansion: uploads playlist; optional "inspect created playlists" to surface
  unlisted/private/deleted videos.
- Videos table (DataTables, customisable columns, lazy row loading in slices of 1,000).
- Aggregate tables: **Tags** (count, first/last used + video), **Geotags** (lat/lng, names, count),
  **Links** (URLs extracted from descriptions via XRegExp, first/last used, count — not
  hyperlinked by default, toggle to enable), **Upload Frequency** heatmap (ApexCharts,
  weekday × hour, timezone offset selector, year filter), **Unavailable** table with
  "Check Unavailable" → Filmot lookup, **Other** aggregate table.
- Progress bar + text; per-stage status messages; failed items recorded with reason
  (console + `failedData`).
- Export ZIP: `about.txt`, `videos.json`, `channels.json`, `playlists.json`,
  `unavailable.json`, one `*.csv` (tab-separated) per table, optional `thumbs/*.png`
  (slow, via CORS proxy). Import ZIP supported.
- Share link. No cancel, no retry, no per-item status UI beyond the tables.

### 4.3 Search page (`search.html` + `youtube-metadata-search.js`)

- Same tables/aggregates/export as Bulk, fed by `search.list` instead of URLs.
- Filters: keywords, timeframe (past hour → past year + custom range), sort (date/rating/
  relevance/title/viewCount), relevance language (~80 languages), safe search, duration
  (short/medium/long), page limit 1–5, live-only, Creative Commons, HQ (720p+), 3D, paid
  promotions, clear-results toggle, random-topic button, absolute-timeframe share links.
- Max 250 videos per search.

### 4.4 Cross-cutting

- Dark mode (Bootstrap `data-bs-theme`, persisted in `localStorage`).
- Shareable URLs for Normal and Search; Bulk share link too.
- No history, no dashboard, no settings page, no local database — all of §5 K/L in the brief
  (Dashboard, History, Settings, SQLite) are **new features**, not ports.
- No thumbnail download manager beyond ZIP export; no reverse-image search beyond Lens links.
- Plausible analytics on the live site (should be dropped in the desktop app).

---

## 5. External service and proxy dependency analysis

| Dependency | Used for | Owned by | Risk for desktop |
|---|---|---|---|
| `ytapi.apps.mattw.io` (YouTube API proxy, `youtube-api-proxy` repo) | **All** YouTube data; `resolve_url` | mattwright324 | **Critical.** Single point of failure; author's key/quota; unknown ToS for third-party desktop use; can throttle/block/retire at any time. |
| `googleapis.com/youtube/v3` | Real API behind the proxy (self-host path) | Google | Needs own API key + quota (10k units/day default); key management in a distributed desktop app (key in binary = extractable). |
| `filmot.com/api/getvideos` | Dead-video archive | Filmot | Hostname-gated to localhost/mattw.io; hard-coded key in public repo; "limited resources — do not misuse, contact first". Needs permission / own arrangement. |
| `web.archive.org` CDX + `cors.apps.mattw.io` | Archived thumbs/storyboards | Internet Archive / author | CORS proxy is the author's; desktop can call archive.org directly (no CORS in Electron main), so this dependency can be dropped. |
| `maps.googleapis.com` static maps | Geolocation image | Google | Hard-coded Maps key in `youtube-metadata.js` (`AIzaSyAa-o55aIMt4YC0mhPyp8WfGql5DVg_fp4`) — author's key, must not ship. Replace with link-only or own key. |
| `img.youtube.com` / `i.ytimg.com` | Thumbnails | Google/YouTube | Public image CDN, no key. Fine. |
| `lens.google.com/uploadbyurl` | Reverse image search | Google | Plain outbound link. Fine. |
| Google / Archive.org / GhostArchive / Hobune / SocialBlade | "More" links | Third parties | Plain outbound links. Fine. |
| `cdn.jsdelivr.net` (+ others) | All JS/CSS libraries | jsDelivr | Dev-time only; desktop bundles via npm. Drop Plausible. |
| `returnyoutubedislike.com` | Mentioned only | RYD project | API call commented out in source. Not a dependency. |

**No other hidden services.** No auth, no accounts, no telemetry beyond Plausible, no cookies.

---

## 6. Electron integration strategy

### 6.1 Recommended approach: adapter over the original engine, not a rewrite

1. **Keep the original untouched** in `engine/original/` (exact copy at the audited commit,
   plus `LICENSE` + attribution). Treat it as a read-only vendor tree.
2. **Port the pure logic** (no DOM) into `engine/adapters/` as TypeScript:
   - `shared.js` → port nearly verbatim (regexes, validators, `formatDuration`, `idx`).
   - `translators.js` → import as data (or generate TS tables from it once, keeping the
     original as the source of truth).
   - `youtube-api-v3.js` → replace `$.ajax` + `localStorage` with a main-process `fetch`
     client exposing the same `ajax(type, data)` shape; keep `baseUrl`/`key`/`quotaUser`
     semantics. The 5 s timeout becomes configurable.
   - `partMap` part lists → keep as data (which parts to request per type). The `postProcess`
     *interpretations* → re-implement as pure functions `(partJson, fullJson) → Interpretation[]`
     (no jQuery, no DOM); the React UI renders them.
   - Bulk/search pipeline → re-implement the staged chain as an async queue in the main
     process (or a worker) with the same stage order, batch sizes (50) and 600 ms pacing,
     **plus** the missing pieces the brief requires: per-item status, retry, cancel,
     persistence of queue state. The original's fail-and-continue behaviour is preserved
     per item, but surfaced in UI instead of only `console.error`.
   - Merge bulk + search: one pipeline, two ID sources (URL expansion vs. `search.list`).
     This removes ~2,400 lines of duplication.
3. **IPC boundary (preload, `contextIsolation: true`, `nodeIntegration: false`, `sandbox`
   where compatible):** renderer never touches network or `fs` directly. Exposed surface:
   `metadata.fetchVideo / fetchChannel / fetchPlaylist`, `bulk.submit / bulk.cancel /
   bulk.retryFailed`, `search.run`, `archive.filmot / archive.wayback`, `export.saveZip /
   export.saveCsv`, `import.loadZip`, `history.*`, `settings.*`. All YouTube/Filmot/Wayback
   calls happen in main (or a utility process) so keys/proxies never reach the renderer.
4. **Persistence:** SQLite (better-sqlite3) in main: history (request → raw JSON + summary),
   bulk job records, settings (base URL, key storage via OS keychain where possible —
   never plaintext in the SQLite file for the API key; use Electron `safeStorage`).
5. **What is NOT ported:** jQuery, Bootstrap, DataTables, Moment (replace), Plausible,
   Jekyll/GitHub Pages scaffolding, the DOM-coupled rendering. React + Tailwind + Zustand
   replace the view layer; TanStack Table (or equivalent) replaces DataTables; a React
   chart replaces ApexCharts (or keep ApexCharts via its React wrapper); JSZip stays for
   ZIP export/import; `highlight.js` or a React JSON viewer for raw JSON.
6. **Offline behaviour:** all metadata calls require network; history/import work offline.
   The app must show service status (proxy/API reachable, quota errors) in the topbar, as the
   brief asks — the original only shows quota errors after a failed submit.

### 6.2 The API-access decision (blocks Phase 2)

| Option | How it works | Pros | Cons |
|---|---|---|---|
| **A. Keep author's proxy** (`ytapi.apps.mattw.io`, key `foo1`) | Zero key management; works immediately | Fastest; matches "no personal key" | Uses someone else's quota/key without agreement; can break/rate-limit the desktop user base; ethically and operationally fragile; Filmot still gated |
| **B. User's own YouTube API key** (settings field, `safeStorage`) | Base URL → `googleapis.com`, key per user | Correct, supported, own quota; exactly what BUILD.md prescribes | Contradicts brief Rule 2; each user needs a Google Cloud project (10k units/day default); key is extractable from a distributed app no matter what |
| **C. Self-host `youtube-api-proxy`** with own key | User runs (or rents) the proxy; app points at it | Key stays server-side; app stays keyless | Still needs a key + a server; most operational overhead |
| **D. yt-dlp / InnerTube-style scraping** | Replace engine | No key | **Forbidden by brief Rules 2–4**; breaks YouTube ToS more directly; out of scope |

**Recommendation:** ask the user to choose A vs. B (with C as a later option). My technical
recommendation is **B** (own key in Settings, optional, with A kept only as a clearly-labelled
fallback the user explicitly enables) — because A cannot be relied on for a shipped product.
If the user insists on "no key, ever", then A is the only honest path and the app must degrade
gracefully when the proxy fails, with that limitation shown in the UI.

### 6.3 Smallest compatible modifications to the original (if integration needs any)

- `youtube-api-v3.js`: swap `$.ajax` → `fetch`, `localStorage` → injected storage. No
  behavioural change.
- `shared.js`, `translators.js`, `youtube-metadata-examples.js`: none (pure data/logic).
- `youtube-metadata.js` / bulk / search: split postProcess/pipeline from DOM; no change to
  requested parts, batch sizes, pacing, or response handling.
- Filmot: keep the call shape, but gate it behind a setting (default off in desktop until
  permission/own key exists) instead of the hostname check.
- Wayback CDX: drop the author's CORS proxy in Electron main (no CORS there); call
  `web.archive.org` directly.

---

## 7. Final recommended folder structure

```text
mw-metadata-desktop/
├── engine/
│   ├── original/                  # VERBATIM copy, audited commit 5b472aa + LICENSE
│   │   ├── js/                    # youtube-api-v3, shared, translators, examples,
│   │   │                          # youtube-metadata, -bulk, -search (read-only reference)
│   │   ├── index.html  bulk.html  search.html
│   │   └── README.md  BUILD.md  PRIVACY.md  TERMS.md
│   ├── adapters/                  # TS ports of the pure logic (shared, translators data,
│   │   │                          # part lists, interpretation functions, bulk pipeline)
│   │   ├── youtubeApiClient.ts    # fetch-based youtube.ajax replacement
│   │   ├── inputParser.ts         # from shared.js
│   │   ├── translators.ts         # generated from translators.js
│   │   ├── partMaps.ts            # video/channel/playlist part lists + interpretations
│   │   ├── bulkPipeline.ts        # staged pipeline + queue, retry, cancel
│   │   ├── searchPipeline.ts      # search.list params + paging (feeds bulkPipeline)
│   │   ├── filmot.ts              # gated, setting-controlled
│   │   └── wayback.ts             # CDX, direct (no CORS proxy)
│   ├── services/                  # main-process: quota tracking, export/import ZIP+CSV,
│   │   │                          # history store (SQLite), settings, service health
│   │   └── …
│   └── compatibility/
│       └── AUDIT-NOTES.md         # this audit + divergence log (any behaviour change
│                                  # vs. original must be recorded here with a reason)
├── electron/
│   ├── main.ts  preload.ts  ipc.ts
│   └── windows/  updater/  (later phases)
├── src/                           # React + Vite + Tailwind renderer
│   ├── pages/                     # Dashboard, Video, Channel, Playlist, Bulk,
│   │   │                          # Search, Thumbnails, Archive, ApiExplorer, History, Settings
│   ├── components/                # MetadataPanel, JsonInspector, ThumbGrid, Tables, …
│   ├── stores/                    # Zustand stores
│   └── lib/                       # formatting, time, export helpers
├── docs/
│   └── PHASE-1-AUDIT.md           # this file
├── package.json  tsconfig.json  vite.config.ts  electron-builder.yml
└── LICENSE-MW-METADATA            # MIT © 2020 Matthew Wright (attribution, keep verbatim)
```

Rules for the tree: `engine/original/` is never edited (any patch goes in `adapters/` with a
note in `compatibility/AUDIT-NOTES.md`); new code is TypeScript; no `App.tsx` god-file;
no metadata field is silently dropped — unknown fields flow through to Raw JSON.

---

## 8. Potential technical risks

1. **API access (BLOCKER, §0/§6.2).** The whole product depends on a key the brief forbids
   requiring, or on a third-party proxy the author can change. No code decision unblocks this;
   only the user's choice does.
2. **Quota exhaustion is normal, not exceptional.** `search.list` costs 100 units/call;
   a 5-page search is 500 units; bulk channel expansion is many 1-unit calls. The app must
   show quota state, count units spent per job, and fail gracefully with the original's
   `quotaExceeded` handling — not pretend calls are free.
3. **Filmot is effectively unavailable as shipped** (hostname gate + public hard-coded key).
   Treat Archive Explorer's Filmot half as "pending permission", Wayback as the working half.
4. **The author's proxy can change semantics** (it is not the Google API surface; e.g. it
   adds `resolve_url`). If the app points at it, pin and monitor the proxy contract; if it
   points at Google directly, `resolve_url` must be re-implemented (vanity resolution via
   `channels.list?forHandle=` / `forUsername=` — a small, documented adapter, not a rewrite).
5. **Desktop distribution of a key (if option B):** any key shipped in or entered into a
   desktop app can be extracted/abused. Mitigate with per-user key entry + `safeStorage`,
   never bundle a shared key, and show quota usage.
6. **YouTube API behaviour drift:** `dislikeCount` already removed (2021); parts can be
   deprecated; `search.list` relevance/ordering changes. The adapter layer must tolerate
   missing parts (the original already does: good/bad/unknown per part) and never crash on
   unknown fields.
7. **Bulk scale:** the original has no upper bound and no persistence; a whole large channel
   (10k+ videos) means hundreds of sequential calls at 600 ms spacing (~minutes) plus
   DataTables rendering. Desktop must stream rows, persist progress, and support cancel/resume.
8. **Rate-limit / 429 / network failure handling is absent in the original** (fail-and-log).
   Retry/backoff/cancel are new code and must be tested as new behaviour, not assumed from
   the original.
9. **Legal/ToS:** MIT licence permits the fork with attribution, but the app remains bound
   by YouTube's ToS and the YouTube API Services terms (original `TERMS.md` is one line
   pointing at them). Bulk/OSINT use must respect those terms and Filmot's "contact first"
   note. No feature may fake engagement or misrepresent data.
10. **Scope creep from the brief:** Dashboard, History, Settings, SQLite, thumbnail download
    manager, and API Explorer are new builds, not ports. They are the majority of Phase 4
    work; Phase 3 must not absorb them silently.

---

## 9. Phase 1 sign-off checklist

- [x] Repository structure inspected (29 files, Jekyll static site, no `package.json`)
- [x] Dependencies mapped (7 original JS modules + 13 pinned CDN libraries)
- [x] Scraping mechanism explained — **it is YouTube Data API v3 via the author's proxy, not scraping**
- [x] Feature inventory completed (Normal / Bulk / Search + export/import + archives)
- [x] External services & proxies analysed (proxy, Filmot, Wayback, Maps key, thumbnails, Lens)
- [x] Electron integration strategy drafted (adapter pattern, IPC, SQLite, `safeStorage`)
- [x] Folder structure recommended
- [x] Risks listed, with the API-key/proxy decision flagged as the Phase-2 blocker
- [x] **User decision recorded 2026-11-29:** API access = **Option A — keep using the author's proxy
  (`ytapi.apps.mattw.io`, key `foo1`), no personal key.** Consequence accepted: the app depends on
  mattwright324's proxy/quota; the app must show service status and degrade gracefully when the
  proxy fails. Fallback to Option B (own key in Settings) stays possible later without redesign —
  the adapter keeps `baseUrl` + `key` configurable.
- [x] **Proxy verified live 2026-11-29:** `videos.list` via proxy returned real data
  (`dQw4w9WgXcQ` → "Rick Astley - Never Gonna Give You Up"); `resolve_url` resolved
  `@Google` → `UCK8sQmJBp8GCxrOtXWBpyEA`; `youtube-api-proxy` repo exists
  (HEAD `81cf4674`); Filmot endpoint reachable (HTTP 200, hostname gate still applies).
- [ ] **User approval required** before Phase 2 (Desktop Foundation)

**Phase 1 is complete. Waiting for approval before Phase 2.**

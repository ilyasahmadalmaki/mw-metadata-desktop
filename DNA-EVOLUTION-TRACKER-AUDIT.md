# DNA Evolution Tracker — Architecture Audit (no code changed)

**Date:** 2026-11-29
**Status:** AUDIT ONLY — waiting for user approval before any code changes.
**Scope:** the brief's "Channel DNA Intelligence / Channel DNA Analyzer / Channel
Blueprint Generator" are referenced as existing systems. **They do not exist in
this codebase.** This audit states what is actually there, what must be built
first, and the safest order to build it in.

## 0. Ground truth: what exists today (verified 2026-11-29)

### 0.1 Modules (11, no DNA module)

`src/lib/modules.ts` + `src/pages/` — Dashboard, Video, Channel, Playlist,
Bulk, Search, Thumbnails, Archive, API Explorer, History, Settings.
No `dna`, `blueprint`, or `project` module, page, or route exists.

### 0.2 Database: one table, no snapshots, no projects

`electron/engine/history.ts` — SQLite via sql.js (pure WASM), file
`userData/history.sqlite`, lazy singleton, persisted by whole-file
`db.export()` after every write.

```sql
history(id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT, input TEXT,
        title TEXT, created_at TEXT, meta_json TEXT)
-- indexes on created_at DESC and kind
```

- A lookup records one row: kind, input string, title, timestamp, small
  `meta_json` (bulk/search rows carry counts only).
- **No per-video data is stored anywhere.** Bulk results live only in React
  state (`useState<BulkResult | null>` in `BulkPage.tsx`); closing the page
  loses them. Export-to-disk (JSON/CSV/ZIP) is the only persistence.
- **No project system exists** — no projects table, no "save this channel as
  a project" concept. A snapshot must therefore be self-contained: it cannot
  lean on a project record that isn't there.

### 0.3 Scraping pipeline (the snapshot source — do not touch)

`electron/engine/services.ts`:

- `lookupSingle(input)` — Normal lookup; `ChannelSummary` carries
  `subscriberCount`, `videoCount`, `viewCount`, `description`, `country`,
  `uploadsPlaylistId`.
- `runBulk(jobId, lines, options, onProgress, signal?)` — the channel
  expansion path: `channels.list` (batches of 50) → uploads playlist (+
  optional created playlists) → `playlists.list` + `playlistItems.list`
  pagination → `videos.list` batches of 50 → `VideoSummary[]` + `Aggregates`
  + `unavailable[]`. Progress events per phase, AbortSignal cancel, partial
  results on cancel.
- `buildVideoSummary(item)` — per video: id, title, channelId/Title,
  publishedAt, description, durationIso/durationText, view/like/comment
  counts (+ disabled flags), categoryId/Name, tags, defaultLanguage /
  defaultAudioLanguage (+ resolved names), privacyStatus,
  liveBroadcastContent, thumbnails (URL set only).
- `buildAggregates(videos)` — tags (tag+count), geotags, links,
  uploadFrequency (month+count).
- All network goes through the author's proxy (`ytapi.apps.mattw.io`, key
  `foo1`, 600 ms pacing, 5 s timeout, 3 s / 15 s submit cooldowns).
  **Quota per snapshot is small:** `channels.list` 1 unit + `playlistItems`
  1/page + `videos.list` 1 per 50 ids. A 444-video channel ≈ 19 units; a
  5,000-video channel ≈ 201 units. (The proxy's real quota is the author's
  and unobservable — snapshots must degrade gracefully and never retry
  blindly. Search is never used for snapshots: `search.list` costs
  100/call.)

### 0.4 What the raw material can and cannot see

Available for DNA features (all deterministic, local, from public metadata):

| Signal | Source | Notes |
|---|---|---|
| Subscriber / video / view counts | `ChannelSummary` | Point-in-time only; a delta needs two snapshots |
| Upload cadence | `publishedAt` per video + `Aggregates.uploadFrequency` | Videos/week, gap distribution, weekday pattern |
| Niche / subniche | `categoryId`, tags, title words | Category is coarse (32 values); niche lives in tags + title tokens |
| Topics / keywords | tags + title/description tokens | Tag coverage varies — many videos have no tags; title tokens are the reliable spine |
| Title formulas | video titles | Separators (`\| : - ( ) [ ]`), questions, numbers, ALL-CAPS, emoji, template shapes |
| Description patterns | descriptions | Length buckets, link presence, chapters/timestamps, CTA lines |
| Duration / format | `durationIso` | Buckets: Shorts ≤60 s, short <4 min, medium 4–20 min, long >20 min. Format beyond duration (e.g. live vs premiere) comes from `liveBroadcastContent` / `privacyStatus` |
| Performance | view/like/comment counts | Public only; medians per period, not per-video "success" claims |
| Thumbnails | `ThumbnailSet` URLs only | **No image analysis exists** — see §6 |

**Hard boundaries (do not cross):** no CTR, no retention, no traffic
sources, no YouTube Analytics. Thumbnail *style* (faces, text, colors)
cannot be measured from metadata at all.

## 1. The missing foundation (read this first)

The brief assumes two systems that must be built before — or as the first
part of — this feature:

1. **Channel DNA Analyzer (feature extractor).** There is no DNA feature
   layer today. `buildAggregates` is the closest thing (tags + monthly
   counts) and is far from a DNA profile. The tracker needs a versioned,
   deterministic extractor that turns a channel's video list into a feature
   profile. This is Phase 7a below, not a prerequisite someone else owns.
2. **Channel Blueprint Generator.** Does not exist. The tracker must not be
   blocked on it: define the handoff contract now (§5), build the generator
   later.

Consequence: "DNA Evolution Tracker" is really three builds in one —
extractor, compare engine, UI. The stage plan in §8 keeps them separate so
each can be verified alone.

## 2. Database schema (extends the existing file, no new DB)

Same file `history.sqlite`. Migration is additive
(`CREATE TABLE IF NOT EXISTS`); the `history` table and all existing data
are untouched. One transaction per snapshot write — a failed snapshot must
never leave a partial snapshot behind.

### 2.1 `dna_snapshots` — one row per capture

```sql
CREATE TABLE IF NOT EXISTS dna_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  channel_id TEXT NOT NULL,
  channel_title TEXT,
  taken_at TEXT NOT NULL,              -- ISO UTC; display converts to WIB
  video_count INTEGER,                 -- channel's own videoCount at capture
  videos_analyzed INTEGER NOT NULL,    -- rows actually stored in dna_snapshot_videos
  videos_requested INTEGER NOT NULL,   -- ids the expansion asked for
  videos_unavailable INTEGER NOT NULL DEFAULT 0,
  subscriber_count TEXT,               -- TEXT like the API: counts are strings
  view_count TEXT,
  completeness_json TEXT NOT NULL,     -- {parts_found, missing_parts, capped, cap_reason}
  dna_version TEXT NOT NULL,           -- e.g. 'dna-v1'; see §3.4
  source TEXT NOT NULL DEFAULT 'bulk', -- 'bulk' (uploads playlist expansion)
  notes TEXT
);
CREATE INDEX IF NOT EXISTS idx_dna_snapshots_channel ON dna_snapshots(channel_id, taken_at DESC);
```

Rules: never UPDATE a snapshot row; a new capture is always a new row.
`videos_analyzed < videos_requested` is normal (private/deleted/unavailable)
and must be shown as data completeness, not hidden.

### 2.2 `dna_snapshot_videos` — compact per-video rows (the only video store)

```sql
CREATE TABLE IF NOT EXISTS dna_snapshot_videos (
  snapshot_id INTEGER NOT NULL REFERENCES dna_snapshots(id),
  video_id TEXT NOT NULL,
  title TEXT,
  published_at TEXT,
  duration_s INTEGER,                  -- parsed from durationIso; NULL if unparseable
  view_count TEXT,
  like_count TEXT,
  comment_count TEXT,
  category_id TEXT,
  tags_json TEXT,                      -- JSON array; usually small
  description TEXT,                    -- full text; needed for description-pattern features
  PRIMARY KEY (snapshot_id, video_id)
);
CREATE INDEX IF NOT EXISTS idx_dna_snap_videos_pub ON dna_snapshot_videos(snapshot_id, published_at DESC);
```

Size estimate: ~1 KB/video → a 444-video snapshot ≈ 0.5 MB; a 5,000-video
snapshot ≈ 5 MB. Fine for sql.js. **Full raw API JSON is NOT stored** —
that would duplicate `exportData`'s job and bloat the DB; the compact rows
hold every field the extractor needs. Raw JSON stays available through the
existing Export (ZIP) flow if the user wants it.

### 2.3 `dna_snapshot_features` — cache, not source of truth

```sql
CREATE TABLE IF NOT EXISTS dna_snapshot_features (
  snapshot_id INTEGER NOT NULL REFERENCES dna_snapshots(id),
  dna_version TEXT NOT NULL,
  kind TEXT NOT NULL,                  -- 'keyword' | 'category' | 'title_template' |
                                       -- 'duration_bucket' | 'cadence' | 'description' | 'performance'
  key TEXT NOT NULL,
  value_num REAL,
  value_json TEXT,
  PRIMARY KEY (snapshot_id, dna_version, kind, key)
);
```

Features are pure functions of `dna_snapshot_videos` + the channel row, so
this table is a **rebuildable cache**: it makes comparison queries cheap
(no re-tokenizing hundreds of titles per compare) and freezes the feature
set per `dna_version`. If the extractor changes, old snapshots keep their
cached v1 features and are flagged "different DNA version — compare with
care" instead of being silently recomputed.

### 2.4 `dna_evolution_reports` — stored comparisons

```sql
CREATE TABLE IF NOT EXISTS dna_evolution_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  channel_id TEXT NOT NULL,
  snapshot_a_id INTEGER NOT NULL REFERENCES dna_snapshots(id),
  snapshot_b_id INTEGER NOT NULL REFERENCES dna_snapshots(id),
  created_at TEXT NOT NULL,
  dna_version TEXT NOT NULL,
  report_json TEXT NOT NULL,           -- the §4 report structure, versioned
  summary TEXT                         -- one-line human summary for the list view
);
CREATE INDEX IF NOT EXISTS idx_dna_reports_channel ON dna_evolution_reports(channel_id, created_at DESC);
```

Reports are immutable once stored; re-running a comparison creates a new
report row. The report JSON carries `sample_size`, `source_snapshot_ids`,
`confidence`, and `limitations` on every section (§4.3).

### 2.5 `dna_evolution_events` — detected shifts, queryable

```sql
CREATE TABLE IF NOT EXISTS dna_evolution_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  channel_id TEXT NOT NULL,
  snapshot_id INTEGER NOT NULL REFERENCES dna_snapshots(id),  -- snapshot where first seen
  event_type TEXT NOT NULL,        -- 'niche_shift' | 'keyword_rise' | 'keyword_fall' |
                                   -- 'format_shift' | 'title_style_shift' | 'cadence_shift' |
                                   -- 'description_shift' | 'duration_shift' | 'positioning_shift'
  magnitude REAL,                  -- 0..1 normalized where meaningful; NULL otherwise
  detail_json TEXT NOT NULL,       -- the numbers behind the event
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_dna_events_channel ON dna_evolution_events(channel_id, created_at DESC);
```

Events are written by the compare engine when a report is generated, so the
timeline view can list shifts without re-running comparisons.

### 2.6 What is deliberately NOT added

- No `dna_projects` table in v1 — a snapshot is keyed by `channel_id`
  alone. Projects (grouping channels, goals, notes) are a later layer; adding
  them now would invent a system the brief doesn't need yet.
- No new database file — one file keeps backup/export simple.
- No full-video raw JSON in the DB (see §2.2).

## 3. Data pipeline (scraping → snapshot → features)

```
Channel page ──► [Take snapshot] ──► IPC snapshot-create ──► main
   (or Tracker page)                       │
                                           ├─► lookupSingle(channel) → ChannelSummary
                                           │   (subscriber/video/view counts, uploads playlist)
                                           ├─► runBulk(uploads playlist URL, {includeCreatedPlaylists:false})
                                           │   (existing engine, untouched; progress + cancel reused)
                                           ├─► persist in ONE transaction:
                                           │   dna_snapshots row + dna_snapshot_videos rows
                                           ├─► extract features (dna-v1) → dna_snapshot_features
                                           └─► return snapshot summary to renderer
```

Notes:

- **Snapshots are taken at capture time in main, not from the renderer.**
  Bulk results exist only in renderer memory; the snapshot must be written
  by the same main-process step that ran the bulk job, before anything is
  returned. A "snapshot this Bulk result" button in the renderer would race
  with page navigation — don't build it that way.
- **Cap videos analyzed per snapshot.** Default: latest **500 videos** by
  publish date (the expansion already returns newest-first from the uploads
  playlist; stop paging after 500). A 5,000-video channel would otherwise
  cost ~200 quota units and minutes of paging per snapshot. The cap and the
  reason are recorded in `completeness_json` and shown in the UI. A
  "full channel" option can exist, but it must show the quota/time cost
  before running.
- **Snapshot scheduling is out of v1.** Snapshots are manual (a button).
  Automatic cadence (weekly, etc.) needs a scheduler + background runs and
  is a later phase; the schema already supports it (`taken_at` + `source`).
- **No fake history.** If only one snapshot exists, the tracker shows the
  snapshot and says comparison needs a second one. Never synthesize a
  baseline, never infer a subscriber delta from a single capture.

## 4. Comparison algorithms (deterministic, local, no AI in v1)

All computation runs in main (`electron/engine/dna*.ts`), never in the
renderer. Inputs are always the two stored snapshots' video rows — never
live API calls during comparison, so a comparison is free (no quota) and
reproducible.

### 4.1 Feature extraction (`dna-v1`, per snapshot)

- **Keywords:** title tokens (lowercased, split on non-letters, stopwords
  removed) + tags. Frequency tables, top 50 kept. Stopword lists: English
  + Indonesian (the user's channels span both; the list is small and
  versioned with `dna_version`). Tag-less videos contribute title tokens
  only — recorded in completeness.
- **Categories:** share of videos per `categoryId` (+ resolved name).
- **Title templates:** each title reduced to a template — numbers →
  `#`, quoted spans → `"…"`, and the separator skeleton kept
  (`"X: Y"`, `"X | Y"`, `"X - Y"`, `"Top 10 X"`, `"Why X?"`, `"X (Y)"`).
  Template frequency per snapshot. Also per-title flags: question mark,
  ALL-CAPS word, emoji present, length bucket.
- **Description patterns:** length buckets, has-links, has-timestamps /
  chapters, has-CTA line (first line match on a small CTA phrase list),
  has-hashtags.
- **Duration buckets:** Shorts ≤60 s / short <4 min / medium 4–20 min /
  long >20 min; median + distribution.
- **Cadence:** videos/week over the snapshot's covered window, median gap
  between uploads (days), weekday histogram.
- **Performance:** median views/likes/comments per video, and the same
  medians restricted to videos published in the last 90 days before the
  snapshot (so old evergreen videos don't mask recent direction). No
  per-video "success" verdicts — medians only.

### 4.2 Diff engine (snapshot A → B)

For each feature kind, compute the same table for A and B and diff it:

- **Shares** (category, duration bucket, template): percentage-point change.
- **Keywords:** rank movement — new in top 50, dropped from top 50, rank
  change ≥10, frequency change ≥50% relative. Reported as rise / fall /
  stable lists with counts.
- **Counts:** subscriber/video/view deltas are shown **only as observed
  deltas between the two snapshots** with both dates labeled — never as a
  "growth rate" without the dates, and never if either snapshot lacks the
  count.
- **Cadence:** videos/week delta, median-gap delta, weekday shift.
- **Thresholds (tunable constants, in one place):** a change is *notable*
  only past a threshold — e.g. category share shift ≥10 pp, keyword rank
  move ≥10, cadence change ≥30%, duration-median crossing a bucket edge.
  Below threshold → "no notable change". Thresholds live in one config
  object so tuning doesn't scatter through the code.

### 4.3 Shift detection and the 2-vs-3 snapshot rule

- With **2 snapshots** the engine can only say "B differs from A by X".
  It **cannot** say whether a change is temporary or consistent — that
  needs ≥3 snapshots. The report must label 2-snapshot findings
  "single-interval observation" and refuse trend language ("growing",
  "abandoning") in favor of "higher in B than in A".
- With **3+ snapshots**, events in `dna_evolution_events` gain a
  consistency flag: seen in 2+ consecutive intervals = "consistent",
  seen once = "one-off (so far)".
- Strategy-shift labels (niche / audience / format / title style /
  schedule / keyword focus / positioning) are **INFERRED**, never
  OBSERVED, and each carries the numbers behind it (e.g. "category X share
  12% → 41% (+29 pp); top keyword 'Y' entered top 10; median duration
  8 min → 22 min").

### 4.4 Report structure (stored as `report_json`)

Exactly the brief's 12 sections: Executive Summary; Major DNA Changes;
Strategy Shift Analysis; Emerging Content Trends; Declining Content Trends;
Keyword Evolution; Title Formula Evolution; Publishing Pattern Changes;
Thumbnail Evolution; Competitor Strategic Interpretation; Opportunities for
Our Channel; Recommended Actions.

Every finding carries: `class` (OBSERVED / INFERRED / RECOMMENDED),
`sample_size`, `source_snapshot_ids`, `confidence` (high/medium/low, from
sample size + completeness), `limitations` (e.g. "38% of videos had no
tags", "snapshot B covers only 500 latest videos"). Sections with no data
render as "insufficient data" — never invented.

## 5. UI/UX design

New module id `dna` ("DNA Evolution Tracker"), added to the `ModuleId`
union in `shared/mwApi.ts`, `MODULES` in `src/lib/modules.ts`, sidebar,
and `App.tsx` routing. Same dark premium styling; reuse `ModuleShell`,
`Field`, `StatCard`, `VideoTable`, `RawJson`, `ExportBar` — no new visual
language.

One page, `src/pages/DnaTrackerPage.tsx`, in four areas:

1. **Channel picker + Take snapshot.** Channel URL/ID input (reuses the
   Channel page's lookup); snapshot list for that channel as a vertical
   timeline (date in WIB, videos analyzed, subscribers, completeness badge,
   DNA version). "Take snapshot" button with progress (reuses the bulk
   progress UI) and the 500-video cap shown up front.
2. **Compare picker.** Checkboxes on the timeline (2+ snapshots); "Compare"
   builds the report. Reports list below (stored reports, re-openable).
3. **Before/After dashboard.** Side-by-side stat cards (subscribers,
   videos, cadence, median duration, median views) with delta arrows;
   keyword movement table (rise/fall with rank + counts); category-share
   bars A vs B; upload-frequency chart A vs B (reuse the Aggregates bars).
4. **Report view.** The 12 sections in reading order, each finding badged
   OBSERVED / INFERRED / RECOMMENDED, with a "copy section" button (ties
   into the already-agreed copy-everywhere upgrade) and Export (JSON via
   the existing `ExportBar` pattern).

Empty states stay honest: "No snapshots yet — take the first snapshot to
start tracking" / "One snapshot — comparison needs a second snapshot taken
later."

## 6. Thumbnail evolution — the honest limitation

The brief asks for "perubahan karakteristik thumbnail" and a "Thumbnail
Evolution" report section. **Metadata cannot see thumbnails.** The app
stores only thumbnail URLs (`ThumbnailSet`: default/medium/high/standard/
maxres). There is no image decoding, no OCR, no face/text/color analysis
anywhere in the codebase, and adding a CV dependency is out of scope for
this phase.

v1 scope for thumbnails (honest, doable):

- Store the `maxres`/`high` URL per video in `dna_snapshot_videos`?
  (Adds one column — cheap.) The tracker can then show a **contact sheet**:
  the newest 12 thumbnails of A vs B side by side for human eyeballing.
  No machine claim about style.
- Measurable machine signals, if wanted: maxres availability rate per
  snapshot (a real, if weak, signal — custom thumbnails are usually
  maxres). Everything else is human judgment in v1.
- The report's Thumbnail Evolution section therefore reports availability
  + the contact sheet, and labels any style reading as human observation,
  not machine output.

Future option (not v1): dominant-color / brightness histograms by
downloading maxres thumbs and analyzing pixels in main. That needs an image
decoder (new dependency, CPU + network per thumbnail) — defer until the
core tracker proves useful.

## 7. Integration with Channel Blueprint (contract, not a build)

The Blueprint Generator does not exist, so the tracker defines the handoff
it will consume later. Every stored evolution report includes a
`blueprint_input` block in `report_json`:

```json
{
  "blueprint_input": {
    "channel_id": "UC…",
    "compared_snapshots": ["2026-11-29", "2026-12-20"],
    "positioning_now": "…one-line observed positioning…",
    "niche_shift": { "from": "…", "to": "…", "evidence": ["…numbers…"] },
    "proven_patterns": ["…"],
    "emerging_patterns": ["…"],
    "declining_patterns": ["…"],
    "opportunities": ["…"],
    "recommendation": "follow | differentiate | avoid",
    "recommendation_reason": "…"
  }
}
```

`recommendation` is one of three values only, each with its reason in
plain language and the evidence listed — the generator later turns this
into a blueprint; the tracker never pretends to be the blueprint. The
"possible strategic reason" for a shift is always phrased as a hypothesis
("possibly …", with the evidence) — never a certainty claim.

## 8. Affected code and database (exact list)

| Area | Change |
|---|---|
| `electron/engine/history.ts` | Add the 5 tables (§2) via migration; new functions `createSnapshot`, `listSnapshots`, `getSnapshot`, `deleteSnapshot`, `saveReport`, `listReports`, `recordEvents`. Existing `history` functions untouched. |
| `electron/engine/dna.ts` | **New.** Versioned feature extractor (§4.1) + thresholds config. Pure functions over video rows; unit-testable without network. |
| `electron/engine/dnaCompare.ts` | **New.** Diff engine + shift detection + report builder (§4.2–4.4). Pure functions over two feature profiles. |
| `electron/engine/snapshots.ts` | **New.** Orchestration: lookup + runBulk + transactional persist + feature extraction (§3). Reuses `services.ts` untouched. |
| `electron/engine/services.ts` | **No changes.** Snapshot capture calls `lookupSingle` + `runBulk` as-is. |
| `electron/engine/youtubeApi.ts` | **No changes.** Same proxy, same key, same pacing. |
| `shared/mwApi.ts` | New types (`DnaSnapshot`, `DnaFeatureProfile`, `EvolutionReport`, `DnaEvent`) + new `MwApi` methods (`dnaTakeSnapshot`, `dnaListSnapshots`, `dnaCompare`, `dnaListReports`, `dnaGetReport`, `dnaDeleteSnapshot`) + `'dna'` in `ModuleId`. |
| `electron/ipc.ts` | New `mw:dna-*` handlers (6). Existing handlers untouched. Snapshot progress reuses the `mw:bulk-progress` channel pattern. |
| `electron/preload.ts` | Expose the 6 new methods. |
| `src/lib/modules.ts` | Add the `dna` module meta. |
| `src/lib/store.ts` | Optional: `dnaChannelId` prefill so the Channel page can send the user to the tracker (same pattern as `bulkPrefill`). |
| `src/App.tsx` | Route `'dna'` → `DnaTrackerPage`. |
| `src/pages/DnaTrackerPage.tsx` | **New.** Timeline + compare + dashboard + report view (§5). |
| `src/components/` | **New (small):** `SnapshotTimeline.tsx`, `KeywordMovement.tsx`, `ShiftBadge.tsx`. Reuse `Field`, `StatCard`, `VideoTable`, `RawJson`, `ExportBar`. |
| `src/pages/ChannelPage.tsx` | One button: "Track this channel's DNA" → sets prefill, navigates to the tracker. |
| `tests/unit.test.mjs` | Extractor + diff tests (tokenizer, templates, keyword movement, thresholds, 2-snapshot trend refusal). |
| `tests/electron-runner/` | Snapshot round-trip (create → rows exist → features cached → delete), compare determinism (same inputs → same report). |
| `tests/e2e.mjs` | Tracker UI: take snapshot (small channel), timeline shows it, compare with 1 snapshot disabled, report renders after 2 snapshots. |
| `history.sqlite` | 5 new tables (§2); `history` table untouched; no data migration. |

## 9. Risks and conflicts

1. **No baseline, no comparison.** The tracker's value starts at the
   *second* snapshot, days/weeks after the first. First-run UX must set
   that expectation, or the user will judge it "empty".
2. **Proxy dependency.** A snapshot is ~19–200 quota units against the
   author's proxy. If the proxy is down or rate-limited mid-snapshot, the
   transaction rolls back and the user retries later. Never write a partial
   snapshot.
3. **sql.js whole-file writes.** Every write rewrites the whole DB file.
   At 0.5–5 MB per snapshot this is fine, but snapshot capture must do ONE
   transaction (one rewrite), not one write per video.
4. **Description storage.** Storing full descriptions roughly doubles
   snapshot size; it is needed for description-pattern features. Acceptable
   at the 500-video cap; revisit if the cap is raised.
5. **Title-template false positives.** Template extraction is heuristic
   (e.g. a channel that always writes "X - Y" looks "formulaic" even if
   topics vary). Mitigation: templates are reported with examples + counts,
   never as a verdict on creativity.
6. **Language/stopwords.** Title tokenization quality depends on the
   stopword list matching the channel's language. Wrong-language stopwords
   pollute keyword tables. Mitigation: pick the stopword list from the
   channel's `defaultLanguage`; unknown language → minimal English list +
   a completeness note.
7. **Thumbnail scope creep.** The most likely argument in review is "but
   the thumbnail style?" — the answer is §6: contact sheet + availability
   in v1, pixel analysis deferred. Don't let v1 absorb a CV dependency.
8. **DNA version drift.** If the extractor changes (v1 → v2), old snapshots
   can't be fairly compared with new ones. Mitigation: cached features per
   version (§2.3) + a visible version badge + a "compare with care" warning
   on cross-version reports.
9. **Scope collision with the agreed Localizations + copy upgrade.**
   That upgrade (Localizations section + copy button on every output) is
   already locked in discussion and still awaits the user's "gas". It is a
   separate, smaller track — do not bundle it into Phase 7. Suggested
   order: Localizations/copy first (small, low-risk, touches the same
   pages), then DNA tracker. Or DNA first if the user prefers — but never
   both in one build.

## 10. Safest implementation stages

- **Stage 7a — Storage + extractor (no visible UI except one button).**
  Tables + `snapshots.ts` + `dna.ts` + IPC + a "Take snapshot" button on
  the Channel page. Verify: snapshot round-trips, features cached,
  transaction rollback on forced failure. No compare, no tracker page yet.
- **Stage 7b — Compare engine + stored reports (still no tracker page).**
  `dnaCompare.ts` + report JSON + unit/harness tests. Verify: deterministic
  output, threshold behavior, 2-snapshot trend refusal, OBSERVED/INFERRED/
  RECOMMENDED labeling on every finding.
- **Stage 7c — Tracker UI + Blueprint handoff.**
  Module, page, timeline, compare picker, dashboard, report view,
  `blueprint_input` block in every report. E2E tests. Verify against the
  live proxy with a small channel.
- **Stage 7d — Later, only if 7a–7c prove useful.** Snapshot scheduling,
  thumbnail color signals, project grouping, auto-update of the tracker.

Each stage ends with tests green and a report, same as Phases 1–6. No stage
touches `services.ts`, `youtubeApi.ts`, the proxy, or the `history` table.

## 11. Open decisions for the user

**DECIDED 2026-11-29 20:30 WIB (user's 4 final decisions — implemented in
order Phase 1 → Phase 2 → Phase 3):**

1. **Snapshot cap:** a configurable setting — 100 / 250 / 500 / 1,000 / All
   (if the scraper supports it); default 500 latest. Stored per
   project/channel, not a permanent 500. (Note: there is no project system
   yet, so Phase 2 stores the limit per channel.)
2. **Thumbnail v1:** Contact Sheet + Max Resolution Thumbnail — maxres
   first, fallback to highest available; store resolution, URL, and status.
3. **Order:** Phase 1 Localizations + copy (done, v0.7.0) → Phase 2 DNA
   Evolution Tracker → Phase 3 Blueprint integration. Stability of existing
   features is not to be sacrificed.
4. **Channel scope:** tracker supports any analyzed channel, but monitoring
   is opt-in — the user picks which channels to track; each channel keeps
   its own snapshot history, data never mixes across channels.

Original open questions (now resolved by the decisions above):

1. ~~Snapshot cap: latest 500 videos by default — keep, raise, or make it
   a setting?~~ → Setting, default 500.
2. ~~Thumbnail v1: contact sheet + maxres availability, or skip thumbnails
   entirely in v1?~~ → Contact sheet + maxres with fallback.
3. ~~Order: Localizations + copy upgrade first, or DNA tracker first?~~ →
   Localizations/copy first.
4. ~~Channel scope: track any channel, or only channels the user picks?~~
   → Any channel, opt-in per channel.

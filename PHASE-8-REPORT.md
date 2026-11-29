# Phase 8 Report — DNA Evolution Tracker, Stage 7a: Storage + Extractor (v0.8.0)

**Date:** 2026-11-29
**Status:** COMPLETE. Unit 14/14, Electron harness 28/28, E2E 36/36 (2 new
checks), zero console errors. No regressions.
**This is Upgrade Phase 2, Stage 7a** of the user's 2026-11-29 plan
(Localizations + copy → DNA Tracker → Blueprint integration). Stage 7b
(compare engine + stored reports) and Stage 7c (tracker UI + Blueprint
handoff) come next, each only after the user's go-ahead.

## What was built

### 1. Snapshot storage (SQLite, same `history.sqlite` file)

Additive migration — the `history` table is untouched. New tables:

- `dna_channel_settings` — per-channel snapshot limit (the user's
  decision: 100 / 250 / 500 / 1,000 / All, default 500, stored per channel).
- `dna_snapshots` — one immutable row per capture: channel id/title,
  `taken_at`, video/subscriber/view counts, videos requested/analyzed/
  unavailable, completeness JSON (capped? cap value, playlist total),
  `dna_version`, source.
- `dna_snapshot_videos` — one compact row per video (~1 KB): id, title,
  published date, duration in seconds, view/like/comment counts, category,
  tags, description, **thumbnail URL + resolution + status** (maxres first,
  fallback to the highest available — the user's Thumbnail v1 decision).
  No raw API JSON is stored.
- `dna_snapshot_features` — cached extractor output per snapshot +
  dna_version (rebuildable from the video rows).
- `dna_evolution_reports`, `dna_evolution_events` — created now, used by
  Stage 7b.

`createDnaSnapshot` writes snapshot + videos + features in **one
transaction** — a failed capture leaves no partial snapshot (verified by a
harness test that forces a bad row and asserts nothing was stored).
Deleting a snapshot cascades to its videos, features, reports, and events.

### 2. DNA feature extractor (`electron/engine/dna.ts`, dna-v1)

Pure, deterministic, local — no network, no AI, nothing claimed that
public metadata can't support:

- **Keywords:** title tokens (EN + ID stopwords) + whole tags, top 50.
- **Categories:** share per category id.
- **Title templates:** formulas reduced to skeletons (numbers → `#`,
  quotes/parens → placeholders), with the first original title kept as the
  example. Plus title flags (questions, ALL-CAPS words, emoji, short/long).
- **Description patterns:** median length, links, timestamps, hashtags,
  CTA presence.
- **Duration buckets:** Shorts ≤60 s / short / medium / long + median.
- **Cadence:** videos/week over the covered window, median gap between
  uploads, weekday histogram.
- **Performance:** median views/likes/comments overall and for the last
  90 days before the snapshot.

### 3. Snapshot capture (`electron/engine/snapshots.ts`)

`takeDnaSnapshot` reuses the existing engine — `lookupSingle` for the
channel, `runBulk` on the uploads playlist — and touches neither. Two
small, backward-compatible engine changes support the cap:

- `BulkOptions.maxVideos` — the cap is applied at the playlistItems stage
  (playlistItems returns newest first, so stopping there keeps the latest
  N videos and saves the remaining quota). The Bulk page never sets it, so
  its behavior is unchanged.
- `BulkResult.playlistTotalResults` — the uploads playlist's total from
  `pageInfo`, so completeness is honest ("100 of 444 videos").

A snapshot of the 444-video Google channel at limit 100 costs ~5 quota
units; a full 5,000-video channel would cost ~200. No retry on proxy
errors — a failed snapshot surfaces its error, it never spins.

**Cooldown retry (found during E2E):** the snapshot button is normally
clicked seconds after the channel page's own lookup, which tripped the
original's 3 s submit cooldown and failed the button on first click. Now
`takeDnaSnapshot` waits the cooldown out once and retries (the wait IS
the cooldown — no extra API calls), showing "Waiting out the submit
cooldown…" in the progress line. Same for the 15 s bulk cooldown.

### 4. UI — one card on the Channel page (the only visible change)

Below the Bulk Scraper button, a **DNA snapshot** card: limit selector
(100 / 250 / 500 / 1,000 / All, prefilled from the channel's saved
setting), **Take snapshot** + Cancel, live progress, and a result line
("Snapshot saved — 100 video(s) of 444 in the uploads playlist, …").
The last snapshot's date/count shows under the card. An "All videos"
choice on a big channel warns about time and quota. A note says comparing
snapshots lives in the tracker UI (Stage 7c).

## Files created / modified

| File | Change |
|---|---|
| `electron/engine/dna.ts` | **New.** Extractor (dna-v1) + thumbnail picker + duration helpers |
| `electron/engine/snapshots.ts` | **New.** Capture orchestration + cooldown retry |
| `electron/engine/history.ts` | 6 DNA tables (additive migration) + snapshot/video/feature/settings CRUD + transactional create/delete |
| `electron/engine/services.ts` | `BulkOptions.maxVideos`, cap in `fetchPlaylistVideoIds`, `playlistTotalResults` on `BulkResult` |
| `electron/engine/types.ts` | `DnaVideoLimit`, `DnaSnapshot`, `DnaSnapshotVideo`, `DnaFeatureRow`, `DnaSnapshotResult`, `DnaSnapshotCompleteness` |
| `electron/ipc.ts` | 6 `mw:dna-*` handlers + cancel map |
| `electron/preload.ts`, `shared/mwApi.ts` | Bridge + `MwApi` surface for the 6 DNA calls |
| `src/pages/ChannelPage.tsx` | DNA snapshot card (limit selector, take/cancel, progress, last snapshot) |
| `tests/unit.test.mjs` | 5 new tests: tokenizer, templates, durations, thumbnails, extractor fixture |
| `tests/electron-runner/main.js` | 3 new tests: limit persistence, rollback on bad row, live @Google snapshot at limit 100 |
| `tests/e2e.mjs` | 2 new checks: snapshot saves from the Channel page + recorded in the store |
| `package.json`, `README.md` | Version 0.7.0 → 0.8.0; status line |

## What did NOT change

- `youtubeApi.ts`, the proxy, pacing, and the original cooldowns are
  untouched. `services.ts` only gained an optional cap and a total field.
- No new module in the sidebar yet (Stage 7c). No project system — the
  limit is stored per channel, which is what the user's decision asked for.

## Test results

- Unit: **14/14** (5 new DNA tests).
- Electron harness: **28/28** (3 new DNA tests), live proxy. One run had a
  single transient failure — Wayback CDX returned HTTP 500 — and the
  re-run went 28/28; the E2E archive checks passed in the same window.
  External-service flakiness, not a regression.
- E2E: **36/36** (2 new DNA checks), production build via CDP. Zero
  console errors/exceptions.
- The E2E failure that found the cooldown bug: the first run failed both
  DNA checks ("snapshot saves" / "recorded in the store") because the
  snapshot's internal lookup hit the 3 s cooldown. Fixed with the retry
  above; the re-run is green and now exercises the retry path.
- TypeScript: clean; full `npm run build` clean.

## Decisions applied (user, 2026-11-29 20:30 WIB)

1. **Snapshot limit = a setting** — 100 / 250 / 500 / 1,000 / All,
   default 500, stored per channel (`dna_channel_settings`).
2. **Thumbnail v1** — maxres first, fallback to highest available;
   resolution + URL + status stored per video row (ready for the 7c
   contact sheet).
3. **Order** — Phase 1 (done, v0.7.0) → Phase 2 (this stage) → Phase 3.
4. **Opt-in scope** — snapshots are only taken when the user clicks the
   button on a channel; nothing is tracked automatically, and each
   channel's snapshots are keyed by its own channel id.

## Next step

Stage 7b — compare engine + stored evolution reports (deterministic diff
over two snapshots, with the 12-section report structure from the audit
and the `blueprint_input` handoff block). Waiting for the user's "gas".

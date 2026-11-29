# Phase 9 Report — DNA Evolution Tracker, Stage 7b: Compare Engine + Stored Reports (v0.9.0)

**Date:** 2026-11-29
**Status:** COMPLETE. Unit 17/17, Electron harness 30/30, E2E 38/38 (2 new
checks), zero console errors. No regressions.
**This is Upgrade Phase 2, Stage 7b** of the user's 2026-11-29 plan
(Localizations + copy → DNA Tracker → Blueprint integration). Stage 7c
(tracker UI: timeline + compare picker + Before/After dashboard + report
view) comes next, only after the user's go-ahead.

## What was built

### 1. The compare engine (`electron/engine/dnaCompare.ts`, new)

Deterministic, local, quota-free: a comparison reads only the two
snapshots' stored video rows and cached features — never the API.

- **Thresholds in one config** (`DNA_DIFF_THRESHOLDS`, audit §4.2):
  category/template share shift ≥10 pp, keyword rank move ≥10 or frequency
  change ≥50%, cadence change ≥30%, performance median change ≥30%,
  duration-bucket shift ≥10 pp, maxres-availability shift ≥10 pp. Below
  threshold the report says "no notable change" instead of inventing a
  story.
- **Keyword movement:** rank maps for both snapshots; keywords classified
  new / dropped / rose / fell / stable. Rising and falling lists are
  sorted by rank movement, not by raw count.
- **Diffs computed:** category shares, title templates (+ flag shares:
  questions, ALL-CAPS, emoji), duration buckets + median (with bucket
  crossing), cadence (videos/week, median gap, busiest weekday),
  description patterns (links, timestamps, hashtags, CTA, median length),
  performance medians (overall + last-90-days), thumbnail maxres rate,
  subscriber/video deltas (shown only as observed deltas with both dates
  labeled, never as a growth rate).
- **New-direction videos:** videos in B that are not in A and match an
  emerging keyword, listed as evidence in the emerging findings.

### 2. The 12-section report (audit §4.4)

Exactly the brief's sections, in order: Executive Summary; Major DNA
Changes; Strategy Shift Analysis; Emerging Content Trends; Declining
Content Trends; Keyword Evolution; Title Formula Evolution; Publishing
Pattern Changes; Thumbnail Evolution; Competitor Strategic Interpretation;
Opportunities for Our Channel; Recommended Actions.

- Every finding carries `class` (OBSERVED / INFERRED / RECOMMENDED),
  `confidence` (high/medium/low from sample size + window comparability),
  `limitations`, `sample_size`, `source_snapshot_ids`, and a 0–1 magnitude.
- Strategy-shift labels (niche / format / title style / schedule /
  keyword focus / positioning) are **INFERRED**, never OBSERVED, each
  with the numbers behind it.
- **The 2-vs-3 snapshot rule is enforced in the report itself:** every
  2-snapshot report is labeled "single-interval observation" — B differs
  from A, nothing more. Trend language ("growing", "abandoning") is
  refused; findings say "higher/lower in B than in A". Consistency needs
  a third snapshot (a later stage).
- Sections with no data render as "insufficient data" — never invented.
- **Thumbnail Evolution is honest about its scope** (audit §6): it reports
  maxres availability rate only. Style itself is human judgment — the
  contact sheet comes in Stage 7c.
- **Opportunities are evidence-backed only:** an abandoned keyword counts
  as a gap only if its videos in A beat the channel median; an emerging
  keyword counts only if its videos in B beat the channel median. Otherwise
  the section says no clear gap was detected.

### 3. The Blueprint handoff (audit §7)

Every stored report includes a `blueprint_input` block: channel id,
compared snapshot dates, one-line positioning now, niche shift
(from/to + evidence), proven / emerging / declining patterns,
opportunities, and a `recommendation` of `follow | differentiate | avoid`
with its reason. The recommendation is a documented heuristic over public
medians (rising recent views + emerging topics → follow; falling recent
views during a pivot → avoid; otherwise differentiate) — never a verdict.

### 4. Storage + orchestration

- `history.ts`: `saveDnaReport`, `findDnaReport` (same pair twice returns
  the stored report — the compare is deterministic), `listDnaReports`,
  `getDnaReport`, `deleteDnaReport`, `recordDnaEvents`, `listDnaEvents`.
  Deleting a snapshot cascades to its reports (verified); deleting a
  report leaves its events, which are attached to the snapshot.
- `snapshots.ts`: `compareDnaSnapshots(aId, bId)` — loads both snapshots,
  normalizes the order (older is always A, ids may be passed either way),
  prefers cached features when the DNA version matches and re-extracts
  from the stored video rows otherwise, compares, stores the report, and
  records events for major findings with magnitude ≥ 0.5 (attached to the
  newer snapshot, max 10 per report).
- IPC: `mw:dna-compare`, `mw:dna-list-reports`, `mw:dna-get-report`,
  `mw:dna-delete-report` (plus preload + `MwApi`).
- `dna.ts`: `profileFromRows` — rebuilds a feature profile from the cached
  rows, so the compare reads the cache when versions match.

## Files created / modified

| File | Change |
|---|---|
| `electron/engine/dnaCompare.ts` | **New.** Thresholds, keyword movement, diff engine, 12-section report builder, blueprint handoff |
| `electron/engine/dna.ts` | `profileFromRows` (cache reconstruction) |
| `electron/engine/snapshots.ts` | `compareDnaSnapshots` orchestration (load → normalize → compare → store → events) |
| `electron/engine/history.ts` | Report + event storage (save/find/list/get/delete reports, record/list events) |
| `electron/engine/types.ts` | `DnaFinding`, `DnaReportSection`, `DnaBlueprintInput`, `DnaEvolutionReport`, `DnaEvent`, `DnaCompareResult` |
| `electron/ipc.ts`, `electron/preload.ts`, `shared/mwApi.ts` | 4 new `mw:dna-*` methods |
| `tests/unit.test.mjs` | 3 new tests: feature round-trip, lofi→jazz pivot diff, invalid pairs + no-change report |
| `tests/electron-runner/main.js` | 2 new tests: synthetic snapshot compare (store/dedup/events/cascade), live @Google 100 vs 250 compare |
| `tests/e2e.mjs` | 2 new checks: second snapshot saves, compare returns a 12-section report via the bridge |
| `package.json`, `README.md` | Version 0.8.0 → 0.9.0; status line |

## What did NOT change

- `youtubeApi.ts`, the proxy, pacing, cooldowns, and `services.ts` are
  untouched. Comparison makes **zero API calls**.
- No tracker UI yet (Stage 7c). No project system. The `history` table is
  untouched.

## Test results

- Unit: **17/17** (3 new DNA compare tests). The lofi→jazz pivot test
  asserts all 12 section keys in order, jazz emerging / lofi declining,
  niche + format + schedule + keyword-focus shifts as INFERRED, the
  blueprint `follow` recommendation (recent views up sharply), and that
  every finding carries class + confidence + limitations + sample size +
  source snapshot ids + a 0–1 magnitude. The no-change test asserts an
  identical profile pair produces zero major changes and a stated
  "no notable change" instead of an invented story.
- Electron harness: **30/30** (2 new). The live @Google compare (100 vs
  250 videos, 35 s) proved the full path on real data and asserted the
  different-limits limitation ("some differences reflect the wider
  window, not a strategy change"). The synthetic test proved
  store → dedup (second compare returns the same report) → events →
  delete → cascade.
- E2E: **38/38** (2 new), production build via CDP. The compare check
  runs through the real bridge (`window.mw.dnaCompare`) after taking two
  snapshots from the Channel page. Zero console errors/exceptions.
- TypeScript: clean; full `npm run build` clean.

## Decisions applied (user, 2026-11-29 20:30 WIB)

1. **Snapshot limit = a setting** — carried over from Stage 7a; the
   compare flags differing limits as a window artifact, not a strategy
   change.
2. **Thumbnail v1** — the report's Thumbnail section uses only the
   stored maxres availability; the contact sheet is Stage 7c.
3. **Order** — Phase 1 (done, v0.7.0) → Phase 2 Stage 7a (done, v0.8.0)
   → this stage → Stage 7c → Phase 3.
4. **Opt-in scope** — unchanged: comparisons only happen for snapshots
   the user took, per channel.

## Next step

Stage 7c — tracker UI: the `dna` module in the sidebar, a
`DnaTrackerPage` (channel picker, snapshot timeline, compare picker,
Before/After dashboard, 12-section report view), the thumbnail contact
sheet, and the Channel page's "Track this channel's DNA" shortcut.
Waiting for the user's "gas".

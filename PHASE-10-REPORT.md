# Phase 10 Report — DNA Evolution Tracker, Stage 7c: Tracker UI (v0.10.0)

**Date:** 2026-11-29
**Status:** COMPLETE. Unit 17/17, Electron harness 31/31, E2E 46/46 (8 new
checks), zero console errors. No regressions.
**This is Upgrade Phase 2, Stage 7c** — the last stage of the DNA
Evolution Tracker. Phase 2 is now complete end-to-end: snapshot (7a) →
compare (7b) → tracker UI (this stage). Phase 3 (DNA Intelligence +
Blueprint integration) remains.

## What was built

### 1. The tracker module (sidebar → page)

New module id `dna` — "DNA Evolution Tracker" — in the sidebar (Dna icon),
`MODULES`, and `App.tsx` routing, following the existing module pattern.
One page, `src/pages/DnaTrackerPage.tsx`, in the four areas from the audit
(§5):

1. **Channel picker + Take snapshot.** Channel URL / @handle / ID input
   (reuses `UrlInput` + the channel lookup). The snapshot card mirrors the
   Channel page: limit selector (100 / 250 / 500 / 1,000 / All, prefilled
   from the channel's saved setting), Take snapshot + Cancel, live
   progress, result message, and the "All videos" quota warning.
2. **Snapshot timeline + compare picker.** `SnapshotTimeline` — newest
   first, WIB date, videos analyzed (+ playlist total), subscribers,
   completeness badge (Capped / Full playlist), DNA version badge, and the
   detected shift events attached to each snapshot (from the 7b events
   table). Checkboxes select snapshots; the Compare button enables only
   when exactly 2 are selected (checking a third replaces the oldest
   selection); with 1 selected the page says plainly that comparison needs
   a second snapshot taken later. Deleting a snapshot is two-click
   (arm → confirm) because it also deletes its reports.
3. **Before/After dashboard** (opens with a report): five stat cards
   (subscribers, videos analyzed, upload cadence, median duration, median
   views) with A → B values and the percentage move; `KeywordMovement` —
   the rise/fall table with rank and counts; category-share bars A vs B
   (violet = older, emerald = newer) for the top 5 categories; uploads-by-
   weekday bars A vs B; and the **thumbnail contact sheet** — the 12
   newest thumbnails of each snapshot side by side, for human eyeballing,
   with the honest note that style is the user's judgment and the report
   makes no machine claim about it.
4. **Report view.** The 12 sections in reading order, each finding badged
   OBSERVED / INFERRED / RECOMMENDED (`ShiftBadge`, with a hover
   explanation of what the class means), with its detail, evidence list,
   confidence / sample size / magnitude, and its first limitation shown.
   Each section has a "Copy section" button (the Phase 7 `CopyButton`);
   the whole report has "Copy report JSON" + "Download JSON" (renderer-side
   file download). The single-interval trend note is shown as an amber
   callout above the sections, and the Blueprint handoff (positioning,
   niche shift, recommendation + reason) has its own card.

Empty states stay honest: no channel → "Load a channel to see its
snapshots, or take the first one"; no snapshots → "take the first
snapshot to start tracking"; one snapshot → the comparison hint above.

### 2. Channel page shortcut

The Channel page's DNA card now has a **"Track this channel's DNA"**
button instead of the "coming next (Stage 7c)" note. It sets the
`dnaChannelId` prefill in the store and navigates to the tracker, which
loads the channel on mount (same pattern as `bulkPrefill`).

### 3. Main-side support (small, additive)

- `mw:dna-snapshot-profile` — one snapshot's feature profile for the
  dashboard (cached when the DNA version matches, else re-extracted from
  the stored video rows; same `resolveBundle` as the compare engine).
- `mw:dna-list-events` — detected shift events for one channel.
- `dna.ts`: category entries in the feature profile now carry the
  resolved display name (`Music`, `People & Blogs`, …), stored in the
  features cache alongside the share — the dashboard's category bars and
  the compare engine read it from there instead of showing raw ids.

## Files created / modified

| File | Change |
|---|---|
| `src/pages/DnaTrackerPage.tsx` | **New.** Channel picker, snapshot card, timeline + compare, reports list, dashboard, contact sheet, 12-section report view |
| `src/components/SnapshotTimeline.tsx` | **New.** Timeline rows, compare checkboxes, event badges, two-click delete |
| `src/components/KeywordMovement.tsx` | **New.** Rise/fall table from two profiles |
| `src/components/ShiftBadge.tsx` | **New.** OBSERVED / INFERRED / RECOMMENDED badge |
| `src/pages/ChannelPage.tsx` | "Track this channel's DNA" shortcut (replaces the Stage 7c note) |
| `src/lib/modules.ts`, `src/lib/store.ts` | `dna` module meta; `dnaChannelId` prefill |
| `src/components/Sidebar.tsx`, `src/App.tsx` | Dna icon; `dna` route |
| `shared/mwApi.ts` | `'dna'` in `ModuleId`; `dnaSnapshotProfile`, `dnaListEvents`; `DnaFeatureProfile`, `DnaFindingClass`, `DnaReportSection`, `DnaEvent` re-exports |
| `electron/ipc.ts`, `electron/preload.ts` | 2 new `mw:dna-*` methods |
| `electron/engine/snapshots.ts` | `getDnaSnapshotProfile` |
| `electron/engine/dna.ts` | Category display names in the profile + cache |
| `electron/engine/dnaCompare.ts` | Category names now read from the profiles (fallback unchanged) |
| `tests/electron-runner/main.js` | 1 new test: profile + events readable for the tracker |
| `tests/e2e.mjs` | 8 new checks: tracker picker/load/timeline, compare disabled with 1 selected, tracker snapshot, tracker compare → report + badges + contact sheet |
| `package.json`, `README.md` | Version 0.9.0 → 0.10.0; status line |

## What did NOT change

- `youtubeApi.ts`, the proxy, pacing, cooldowns, and `services.ts` are
  untouched. The snapshot and compare engines are unchanged (the category
  name is display data carried in the profile).
- No new tables. No project system. The `history` table is untouched.

## Test results

- Unit: **17/17** (unchanged — the category-name addition is covered by
  the existing 7b pivot test, which still asserts the niche shift reads
  "Music → People & Blogs").
- Electron harness: **31/31** (1 new: profile read from the cache with
  the resolved category name, missing snapshot → null, events listed and
  attached to the newer snapshot).
- E2E: **46/46** (8 new), production build via CDP. The tracker flow
  runs end-to-end in the real app: load @Google → timeline shows the
  stored snapshots → compare stays disabled with 1 selected → take a
  snapshot from the tracker → select 2 → compare renders the report with
  its class badges and the contact sheet with real thumbnail images.
  Zero console errors/exceptions.
- TypeScript: clean; full `npm run build` clean.

## Decisions applied (user, 2026-11-29 20:30 WIB)

1. **Snapshot limit = a setting** — carried over; the tracker reuses the
   per-channel saved limit.
2. **Thumbnail v1** — contact sheet + maxres availability, as decided;
   the page states plainly that style is human judgment.
3. **Order** — Phase 1 (done, v0.7.0) → Phase 2 Stage 7a (v0.8.0) →
   Stage 7b (v0.9.0) → this stage. Phase 2 is complete.
4. **Opt-in scope** — unchanged: the tracker only shows channels the user
   loads and snapshots the user takes.

## Known limitation (inherited, not new)

Thumbnail previews do not render in this Linux VM (the egress proxy
blocks renderer image loads from `i.ytimg.com`; the main-process download
of the same URL works). The contact sheet's images exist in the DOM with
real `ytimg` URLs (asserted by E2E) and are expected to render on a
normal Windows PC — same caveat as the Thumbnails page since Phase 4,
still to be confirmed by the user's smoke test.

## Next step

Phase 3 — DNA Intelligence + Blueprint integration: build the Channel
DNA Analyzer / Blueprint Generator layer on top of the tracker, consuming
the `blueprint_input` handoff that every stored report already carries.
Scope and order to be agreed with the user first.

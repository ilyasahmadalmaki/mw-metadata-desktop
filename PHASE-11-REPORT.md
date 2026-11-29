# Phase 11 Report — Blueprint Generator + Search "Get metadata" (v0.11.0)

**Date:** 2026-11-30
**Status:** COMPLETE. Build exit 0, typecheck exit 0, unit 20/20, Electron
harness 32/32, E2E 54/54 (up from 46/46 in Phase 10), zero console
errors. No regressions.
**This is Upgrade Phase 3, first half** — the Blueprint Generator that
consumes the `blueprint_input` carried by every stored DNA evolution
report (Phase 9), plus the "Get metadata" button on Search Explorer rows
that the user asked for on 2026-11-30. The second half of Phase 3 (DNA
Intelligence integration) and the YouTube Downloader (Phase 12) remain.

## What was built

### 1. Blueprint Generator engine — `electron/engine/blueprint.ts` (new, 200 lines)

Pure, deterministic engine: `generateBlueprint(report)`,
`buildBlueprintSteps(report)`, `blueprintToMarkdown(bp)`. No database
changes — a blueprint is generated on demand from a stored report and is
deterministic except for `generatedAt`.

**Honesty rules (enforced in code, not just in prose):**

- Steps come ONLY from the report itself: RECOMMENDED findings in the
  report's `opportunities` section (source `opportunity`, timebox
  "This week"), then RECOMMENDED findings in its `actions` section
  (source `action`; a step titled like a snapshot action gets
  "Next 2 weeks"), then one step per emerging pattern ("Publish 2–3
  videos in the emerging direction…", source `emerging`), then one step
  per declining pattern ("Pause the declining direction…", source
  `declining`). Nothing is invented: a step's `why` is always the
  finding's own evidence, and an empty section is stated as empty in the
  document ("No emerging pattern in this interval.").
- The emerging step is SKIPPED when the report's recommendation is
  `avoid` — a blueprint must never tell the user to chase a direction
  the report says to avoid.
- The standing methodology step "Take a third snapshot in 7–14 days"
  is appended only when no step already says it, and is labeled as a
  standing methodology step, not as report evidence. It is the only step
  a completely empty report still produces.
- Steps are capped at 8 and deduplicated by normalized title.
- The Markdown document (`# Channel Blueprint — <channelId>`) carries
  the positioning now, niche shift, recommendation (uppercase) +
  reason, proven / emerging / declining patterns, opportunities, the
  action plan as a `- [ ]` checklist with timebox + why, and a
  `## Honest limits` section that repeats the report's own limitations
  (including the single-interval caveat). Dates in the document use WIB.

Types live in `electron/engine/types.ts`: `BlueprintStep` (`id, title,
detail, why, timebox, source`) and `ChannelBlueprint` (`channelId,
reportId, generatedAt, comparedSnapshots, positioningNow, nicheShift,
recommendation, recommendationReason, provenPatterns, emergingPatterns,
decliningPatterns, opportunities, steps, markdown, limitations`).

### 2. Blueprint wizard in the DNA Tracker (in-app + exportable document)

The user chose "Keduanya" — BOTH an exportable strategy document AND an
in-app step-by-step wizard — so the report view in
`src/pages/DnaTrackerPage.tsx` now has a **"Channel Blueprint"** card
directly after the Blueprint handoff card:

- **Generate Blueprint** button → the wizard renders the steps as a
  checklist (checkbox per step, timebox chip, "Why:" line with the
  step's evidence). Checked steps persist in the page's local state
  while the report is open; opening another report resets them.
- Progress bar: "x / y steps done" + percentage, updating live as
  steps are checked.
- **Copy blueprint** (copies the Markdown document) and **Download .md**
  (renderer-side download, filename
  `channel-blueprint-<channelId>-<dateA>-to-<dateB>.md`).
- A limitations line under the wizard ("Based only on this
  two-snapshot report — …"), so the honest limits are visible next to
  the plan, not buried in the document.
- Wiring: new IPC handler `mw:dna-blueprint` in `electron/ipc.ts`
  (`getDnaReport(reportId)` → `generateBlueprint` → blueprint or
  `null`), exposed through `electron/preload.ts` and declared in
  `shared/mwApi.ts` (`MwApi.dnaBlueprint`). The Blueprint lives inside
  the DNA Tracker report view — no new sidebar module.

### 3. "Get metadata" button on every Search Explorer row

Per the user's request ("video yg tampil harus ada tombol untuk get
metadata bro biar enak"): `src/components/VideoTable.tsx` takes an
optional `onGetMetadata` prop; when present, the table gains a
"Metadata" column with a small violet **Get metadata** button (lucide
`FileSearch` icon) on every row. `src/pages/SearchPage.tsx` passes a
handler that sets the video lookup prefill to
`https://youtu.be/<videoId>` and navigates to the Video Scraper, where
the lookup runs automatically. The Bulk page does not pass the prop, so
its table is unchanged.

One implementation pitfall, fixed in the same session: the lucide
`Map` icon import in `DnaTrackerPage.tsx` shadowed the global `Map`
constructor used by the compare picker (`new Map(...)`). The icon is
now imported as `MapIcon`.

## Files changed

| File | Change |
|---|---|
| `electron/engine/blueprint.ts` | NEW — pure blueprint engine (200 lines) |
| `electron/engine/types.ts` | `BlueprintStep` + `ChannelBlueprint` types |
| `shared/mwApi.ts` | `ChannelBlueprint` import + re-export; `MwApi.dnaBlueprint` |
| `electron/ipc.ts` | `mw:dna-blueprint` handler |
| `electron/preload.ts` | `dnaBlueprint` bridge method |
| `src/pages/DnaTrackerPage.tsx` | Blueprint card: wizard, progress, Copy, Download .md |
| `src/components/VideoTable.tsx` | Optional `onGetMetadata` prop + Metadata column |
| `src/pages/SearchPage.tsx` | Passes the Get-metadata handler |
| `package.json` | Version 0.10.0 → 0.11.0 |
| `tests/unit.test.mjs` | 3 new blueprint tests |
| `tests/electron-runner/main.js` | 1 new blueprint test (stored-report round-trip) |
| `tests/e2e.mjs` | 6 new checks (Get metadata ×3, Blueprint wizard ×3) + cooldown timing fix (see below) |

## Tests

- **Unit: 20/20** (was 17/17). The 3 new tests use a synthetic report
  fixture and assert: steps come from the report itself with the right
  sources/timeboxes; an `avoid` verdict skips the emerging step; an
  empty report still yields only the third-snapshot step and states its
  empty sections honestly in the Markdown; `blueprintToMarkdown` is
  deterministic.
- **Electron harness: 32/32** (was 31/31). The new test builds two
  synthetic snapshots (lofi → jazz), compares them, reads the stored
  report back, generates the blueprint, and asserts steps + Markdown
  sections + limitations; it also asserts a missing report reads as
  `null` and that deleting the snapshots cascade-deletes the report.
- **E2E: 54/54** (was 46/46), zero console errors. The new checks:
  search rows show a Get metadata button; clicking the first one opens
  the Video page with the URL prefilled; after a report is open,
  Generate Blueprint renders the wizard, the .md download is offered,
  and checking a step updates the "x / y steps done" progress.
- **One real failure, fixed:** the first E2E run was 53/54 —
  "history reopen runs the lookup on the Video page" failed. Cause:
  the new Get-metadata step runs a normal lookup, and the history
  reopen lookup landed inside the intentional 3-second submit cooldown
  that protects the proxy quota. This is test timing, not a product
  bug — the app correctly rejects the second lookup with a cooldown
  message. Fix (test only): a 4-second sleep before the history
  reopen, matching the existing cooldown sleeps elsewhere in the
  suite. Re-run: 54/54.

## What is NOT in this phase

- No database changes, no new tables, no snapshot-engine changes.
  Blueprints are generated on demand and are not stored.
- No DNA Intelligence integration beyond the Blueprint (the remaining
  half of Phase 3) and no YouTube Downloader (Phase 12) — both queued.
- The blueprint is only as good as its report: it inherits the
  two-snapshot single-interval limitation and says so in the document.
  A third snapshot in 7–14 days is the standing next step, and the
  wizard includes it.

## Next steps (need the user's word)

1. **Push v0.11.0 source to GitHub** (`main`) — text files via the
   GitHub connector, same procedure as v0.10.0.
2. **Phase 12 — YouTube Downloader** (scope already approved
   2026-11-30): new Downloader module, yt-dlp + ffmpeg bundled in the
   installer, URL + in-app search, single video, output to the system
   Downloads folder.
3. **Release v0.11.0** — the user builds the exe on their Windows PC
   and publishes it, as with v0.10.0, unless they ask otherwise.

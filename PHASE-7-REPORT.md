# Phase 7 Report — Localizations + Copy Everywhere (v0.7.0)

**Date:** 2026-11-29
**Status:** COMPLETE. Unit 9/9, Electron harness 25/25, E2E 32/32 (5 new
checks), zero console errors. No regressions.
**This is Upgrade Phase 1** from the user's 2026-11-29 decisions (see
"Decisions" at the end). Phase 2 (DNA Evolution Tracker) and Phase 3
(Blueprint integration) come next, each only after the user's go-ahead.

## What was built

### 1. Localizations section — beyond the original

The app already requested the `localizations` part and the data sat in the
Raw JSON tab. Now Video, Channel, and Playlist pages each show a
**Translations** section in the Overview tab:

- Per language: BCP 47 code badge (e.g. `ID`, `PT-BR`), resolved language
  name (e.g. "Indonesian / Indonesia"), the translated title, and the
  translated description.
- The original site lists only codes + names. This build shows the actual
  translated content — the thing the user asked for ("lebih jauh dari asli").
- The section renders only when the `localizations` part was returned (the
  Metadata tab's part status says so when it isn't). When the part is
  present but empty, the section says "no translations" instead of hiding.
- Language names reuse the ported `formatBcp47(bcp47Lookup(code))` — the
  same resolver the original uses for the default language.

Verified live with Ed Sheeran "Shape of You" (`JGwWNGJdvx8`): **6
translations** — de, en, fil, hi, id, pt-BR — including a genuinely
translated title ("Hugis ng Katawan Mo" in Filipino).

### 2. Copy button on every output

One shared component, `src/components/CopyButton.tsx`: click → copies →
check + "Copied" for 2 s. Renders nothing for empty values, so nullable
fields never show a dead button. Clipboard denial fails silently (the user
can still select the text). `RawJson`'s "Copy JSON" was refactored onto the
same component — one implementation, same behavior.

Where copy buttons now live:

- **Video / Channel / Playlist pages:** title, id, published/created date,
  custom URL, every `Field` row (category, language, privacy, country,
  uploads playlist — the button appears automatically for string values),
  every `StatCard` (copies the raw count, not the formatted "1.84B"),
  description, tags, every translated title/description, "Copy all" for
  tags and for all translations, thumbnail URLs in the Thumbnails tab.
- **Tags:** each chip is now a `TagChip` — click a tag to copy that tag
  (per-chip check feedback); "Copy all tags" copies the comma-separated
  list. Same in the Bulk/Search aggregates.
- **VideoTable (Bulk/Search):** per-row title + video id copy.
- **Aggregates:** tags (copy-all + per-chip), geotag coordinates, every
  description link, upload-frequency list ("Copy" → `2024-01: 5` lines).
- **History:** per-row copy of the input URL/ID.
- **Archive:** per-capture copy of the full Wayback URL.
- **Already had copy (unchanged):** Raw JSON ("Copy JSON"), Thumbnails
  page ("Copy URL" per variant).

## Files created / modified

| File | Change |
|---|---|
| `electron/engine/types.ts` | `LocalizationEntry` interface; `localizations: LocalizationEntry[]` on `VideoSummary`, `ChannelSummary`, `PlaylistSummary` |
| `electron/engine/services.ts` | `buildLocalizations()` (sorted by code, null-safe, BCP47 names); wired into the three summary builders |
| `shared/mwApi.ts` | Re-exports `LocalizationEntry` |
| `src/components/CopyButton.tsx` | **New.** Shared copy button (icon-only or labeled) |
| `src/components/TagChip.tsx` | **New.** Click-to-copy tag chip with per-chip feedback |
| `src/components/Localizations.tsx` | **New.** Translations section (code + name + title + description + copy) |
| `src/components/Fields.tsx` | `Field` gains `copyText` (defaults to the shown string); `StatCard` gains `copyText` |
| `src/components/RawJson.tsx` | Copy logic replaced by the shared `CopyButton` |
| `src/components/VideoTable.tsx` | Title + video-id copy per row |
| `src/components/Aggregates.tsx` | Tags copy-all + `TagChip`; geotag coords, links, upload-frequency copy |
| `src/pages/VideoPage.tsx` | Title/id/date copy, stat copyText, tags + description copy, `LocalizationsView`, thumbnail URL copy |
| `src/pages/ChannelPage.tsx` | Same pattern (title, custom URL, id, created, stats, description, localizations) |
| `src/pages/PlaylistPage.tsx` | Same pattern (title, id, created, stats, description, localizations) |
| `src/pages/HistoryPage.tsx` | Per-row input copy |
| `src/pages/ArchivePage.tsx` | Per-capture Wayback URL copy |
| `tests/electron-runner/main.js` | New harness test: `buildLocalizations` mapping + all three summaries carry it |
| `tests/e2e.mjs` | 5 new checks: Shape of You title, Translations (6), Filipino title, "Copy all" present, copy flips to "Copied" |
| `package.json`, `README.md` | Version 0.6.0 → 0.7.0; status line |

## What did NOT change

- No change to `youtubeApi.ts`, the proxy, pacing, cooldowns, or any
  scraping behavior. No new IPC channels (localizations ride the existing
  summary payloads). No database change. No change to the `history` table.
- `services.ts` builders only gained one field; the original part requests
  are untouched.

## Known quirks (inherited, not introduced)

- **`pt-BR` reads "Portuguese / Portugal".** The ported BCP47 lookup tries
  the language code as a country code first (`pt` → PT Portugal) before
  `BR`. The original does the same lookup order. Cosmetic only; recorded
  in the harness test so any future fix is a deliberate decision, not an
  accident.
- **`fil` (Filipino) shows "Unknown language".** The translators table is
  ISO 639-1 (two-letter codes); `fil` is ISO 639-2. Pre-existing limitation
  from Phase 3. The translated title/description still display and copy
  fine — only the language name is missing.
- **Per-section "Copy all" was added as a judgment call** for tags and
  translations (the user's open question from 2026-11-29 was never
  answered). It is additive and removable — say the word and it goes.

## Test results

- Unit: **9/9** (`npm run test:unit`).
- Electron harness: **25/25** (`npm run test:electron`, live proxy),
  including the new `buildLocalizations` test.
- E2E: **32/32** (`npm run test:e2e`, production build via CDP), including
  the 5 new localization/copy checks. Zero console errors/exceptions.
- TypeScript: clean (`tsc --noEmit`); full `npm run build` clean.

## Decisions recorded (user, 2026-11-29 20:30 WIB)

1. **Snapshot limit = a setting:** 100 / 250 / 500 / 1,000 / All (if the
   scraper supports it). Default 500 latest. Stored per project/channel,
   not a permanent 500 cap. (Applies to Phase 2 — the setting needs a
   per-channel store; there is no project system yet, so Phase 2 will store
   it per channel.)
2. **Thumbnail v1:** Contact Sheet + Max Resolution Thumbnail — maxres
   first, fallback to the highest available resolution; store resolution,
   URL, and status per thumbnail. (Phase 2.)
3. **Order:** Phase 1 Localizations + copy → Phase 2 DNA Evolution Tracker
   → Phase 3 Blueprint integration. Stability of existing features is not
   to be sacrificed.
4. **Tracker scope:** all channels the app can analyze, but monitoring is
   **opt-in** — the user picks which channels to track; nothing is tracked
   automatically. Each channel keeps its own snapshot history; data never
   mixes across channels. (Phase 2.)

## Next step

Phase 2 — DNA Evolution Tracker, per `DNA-EVOLUTION-TRACKER-AUDIT.md`
(Stage 7a storage + extractor first). Waiting for the user's "gas".

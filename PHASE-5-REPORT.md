# Phase 5 Report — Testing (v0.5.0)

Date: 2026-11-29. Status: **COMPLETE — 58/58 checks green.**
Decision in force: **Option A** — author's proxy (`ytapi.apps.mattw.io`, key `foo1`).

## 1. What was built

Three test layers, all runnable from `package.json` and all committed to the repo:

| Layer | Command | What it covers |
|---|---|---|
| Unit (Node's built-in runner, no deps) | `npm run test:unit` | Pure engine: `input.ts` (URL classification, id validation, durations, helpers), `translators.ts` (categories, ISO 639-1/3166, BCP 47), `parts.ts` (part lists, per-part found/missing) |
| Electron harness (real Electron, live proxy) | `npm run test:electron` | Error mapping, pacing, `lookupSingle` (valid/invalid/garbage/channel/playlist/cooldown), summaries, aggregates, `runBulk` (mix + cancel), `runSearch`, History (SQLite), Export/Import round-trip, Wayback, thumbnails |
| End-to-end (CDP driving the real UI) | `npm run test:e2e` | What the user actually sees: error states, cooldown message, bulk progress + cancel, search, history reopen, thumbnails, archive, API explorer, export, theme persistence, dashboard, zero console errors |

`npm run test` runs unit + harness. E2E stays separate because it needs the
app launched first with a debug port (`npx electron . --remote-debugging-port=9222`).

The harness app (`tests/electron-runner/`, package name `mw-metadata-tests`)
has its own `userData` directory, so history/export tests never touch the
real app's data. The test folders are not included in the packaged app.

## 2. Results

- **Unit: 8/8.** Includes the original's quirks, asserted deliberately:
  `isValidVideoId` is unanchored (a valid id anywhere in the string matches),
  `parseQuery('')` yields one empty pair, duplicate ISO 639 `nl`/`ro` rows
  keep first-match semantics, ISO 3166's literal name for US is
  "United States of America (the)", and `bcp47Lookup('id')` returns both
  "Indonesian" and "Indonesia" (the code is both a language and a country).
- **Electron harness: 24/24** (live proxy, ~80 s). Highlights: valid video
  found with 10 parts (≥9 found); invalid id → `not_found` with the message
  that also covers private/deleted videos; garbage → `invalid_input`;
  cooldown returns `retryAfterMs`; bulk with valid + duplicate + invalid
  lines → 2 videos, 1 unavailable; cancel mid-job (Rick Astley channel,
  444 videos) → `cancelled: true` with partial results; search → 50 videos;
  history record/search/stats/delete/clear; export ZIP → import round-trip
  (3 lines: 2 videos + 1 unavailable); Wayback 200+ page captures;
  thumbnail download saved a real 65 KB file.
- **E2E: 26/26** (live app, ~90 s). Invalid video shows the not-found text,
  immediate re-run shows the cooldown message, valid video shows title +
  stats, export reports its folder, bulk shows live "Working:" progress and
  cancels to partial results, search returns 50 videos, history entry reopens
  into a fresh lookup, thumbnails list 12 variants, archive lists both
  capture kinds, API Explorer returns raw JSON with the quota cost, theme
  toggle flips and persists, dashboard shows real counts — **zero console
  errors/exceptions**.

## 3. Bugs found by the tests (and fixed)

1. **Wrong channel id in the tests (test bug, not app bug).** The harness
   and E2E used `UCUAXFkgsw1L7xaCfnd5JJOw` for Rick Astley's channel; the
   real id is `UCuAXFkgsw1L7xaCfnd5JJOw` (lowercase `u`). The proxy returns
   `totalResults: 0` for the wrong id, so the "cancel" bulk job finished in
   1.4 s with 0 results before the abort ever fired — the test was passing
   vacuously. Fixed in all three test files; the cancel test now genuinely
   aborts a ~15 s job. (Phase 3's bulk-B run used the correct id, which is
   why it returned 444 videos.)
2. **`runSearch` crashed when called without a signal.** The harness called
   it with two arguments; the page loop's `signal.throwIfAborted()` threw
   `TypeError: Cannot read properties of undefined (reading 'aborted')`.
   The IPC layer always passes a signal, so the shipped app never hit this —
   but the crash class was real. **Fix:** `signal` is now optional in
   `runBulk` and `runSearch` (`signal?: AbortSignal`, guarded
   `signal?.throwIfAborted()` / `signal?.aborted` in both catch blocks),
   matching the helper functions which already accepted an optional signal.
   A regression test calls `runSearch` with no signal and asserts it
   returns a result object.
3. **Wayback "nonsense id → 0 captures" was a false expectation.**
   `aaaaaaaaaaa` genuinely has 39 archived captures (it is a common test
   placeholder). The test now asserts only that garbage input returns an
   array without throwing.
4. **E2E textarea setter (test bug).** The helper used the
   `HTMLInputElement` value setter on a `<textarea>`, which throws
   "Illegal invocation" — React state never updated, so Bulk's Start button
   stayed disabled and the whole bulk section failed. Fixed by picking the
   setter from the element's own prototype.
5. **E2E progress assertion was racy (test bug).** The 2-video job finishes
   in ~1 s, so the literal "Starting…" text was gone before the first
   500 ms poll. The progress assertion now targets the long channel job
   ("Working:" is visible for seconds there).

## 4. Files created / modified
- `tests/unit.test.mjs` — new (8 tests).
- `tests/electron-runner/{package.json,main.js}` — new (24 tests).
- `tests/e2e.mjs` — new (26 checks).
- `electron/engine/services.ts` — `runBulk`/`runSearch` signal made optional
  (fix #2 above).
- `electron/engine/youtubeApi.ts` — `apiErrorFromBody` exported for the
  harness (no production behavior change).
- `package.json` — version 0.5.0; scripts `test`, `test:unit`,
  `test:electron`, `test:e2e`.
- `README.md` — status updated to Phase 5 complete.

## 5. What Phase 5 did NOT cover (honest gaps)
- **A real private video** was not tested with its own id: the API returns
  empty `items` for private videos exactly like for a nonexistent id, and
  that shared branch is proven by the invalid-id test — but an actual
  private video id owned by the user was never fed in. To cover it, run a
  lookup on one of your own private videos and confirm it shows the
  not-found message.
- **Proxy-down behavior** was not tested end to end: the proxy stayed up
  all day. The error-mapping code for it is unit-tested (`network_error`,
  `timeout`, `quota_exceeded`), and the topbar's offline state exists, but
  no run observed the app with the proxy actually unreachable. Phase 6's
  clean-Windows check is a good moment to also test with the network off.
- **A large bulk beyond one channel** (e.g. 100+ mixed inputs, several
  channels at once) was not run; the biggest job was the 444-video channel
  expansion. Bulk concurrency is still fixed at 1 (the original's serial
  pacing) — the Settings stepper (1–5) is stored but the engine does not
  parallelize yet; that is a Phase 6 / post-Phase-6 decision, not a bug.
- **Thumbnail previews in the VM** are still blocked by the VM egress proxy
  (Phase 4 note) — download is verified, preview rendering is deferred to
  the clean-Windows check in Phase 6.
- The E2E import-file picker (native dialog) is still not drivable by the
  automated suite; import parsing is covered by the harness round-trip.

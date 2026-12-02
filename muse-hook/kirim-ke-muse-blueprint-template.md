# Kirim ke Muse — Blueprint Template (Muse-side)

Used when a "Kirim ke Muse" job rings the bell. The blueprint is built
ONLY from the job JSON the app sends — never from memory of other
channels, never invented.

## Input contract

Job JSON fields, all optional except `jobId` + `video.videoId` + `video.url`:
`video.title`, `description`, `tags[]`, `categoryId`, `category`,
`defaultLanguage`, `defaultAudioLanguage`, `publishedAt`, `duration`,
`durationSeconds`, `viewCount`, `likeCount`, `commentCount`,
`thumbnails[]` (highest-first), `channelId`, `channelTitle`,
`localizations[]` (code, languageName, title, description).
Missing fields are OMITTED from the job entirely — a missing field in the
blueprint means "not in the source metadata", never a guess.

## Honesty rules (same spirit as the in-app Blueprint Generator)

- NEVER write inline field citations — no "— dari `video.title`", no
  "(dari `video.tags`, 26 tag)", no "from `video.categoryId 10`". A
  blueprint must read clean, like a finished document, not a lab report.
  Every fact still comes ONLY from the job JSON; the app keeps the raw
  job, so traceability lives there, not in the text. (The app also
  strips any such fragment on display as a safety net — but generation
  must not write them.)
- No CTR, retention, traffic-source or Analytics claims — the job has none.
- One video cannot prove a cadence. `publishedAt` is ONE data point: state
  the source video's publish weekday + WIB time, then label the schedule
  below as a SUGGESTION to test, not a clone of a proven pattern.
- View/like/comment counts are a snapshot at scrape time, not a promise.
- Channel-name suggestions must be new names in the source's niche, not
  the source channel's own name and not a copy of a competitor's brand.
- If the job is a bare summary (only videoId + url), say so plainly and
  deliver only the Studio-settings skeleton + name ideas from the title —
  do not pad with generic advice.

## Blueprint structure (deliver in chat, copy-paste ready)

1. **Sumber** — title, channel, URL, duration, publish time (WIB),
   views/likes/comments at scrape time, jobId.
2. **Nama channel (3 opsi)** — each with one line why it fits the source
   niche; mark the recommended one.
3. **Setting YT Studio** — category (from source, or nearest match with
   reason), default language + audio language, channel description
   (cloned structure, rewritten wording — 2–3 short paragraphs in the
   source's voice), default title formula, default description template
   with placeholders. Write BOTH descriptions as Markdown blockquotes
   (`> ` at the start of every line, `>` alone for a blank line) — the
   app renders them as clean quote boxes.
4. **Formula judul** — 3–5 title patterns lifted from the source title's
   structure (hook + detail + detail), with one worked example each.
5. **Tag / keyword** — the source's tags verbatim (if present), plus the
   3–5 core keywords the niche repeats; mark which came from the source.
6. **Jadwal upload (saran)** — source publish weekday/time (WIB) + a
   starter cadence to test (e.g. same weekday/time, 2x/week), labelled
   as a test, with "confirm after 2–3 uploads" note.
7. **Pola thumbnail & format** — only what the job actually shows
   (thumbnail variant/resolution present, duration bucket, title length).
   Nothing about colours or layout unless the thumbnail URL's variant
   proves it — say "cek thumbnail sumber" where the job is silent.
8. **Langkah pertama (checklist)** — create channel → apply settings →
   upload pilot with the template → measure after 48h. Max 6 items.

## Continuations (job.kind === "continuation")

A continuation is NOT a new blueprint — it is the NEXT video's
material for an already-locked blueprint. Scope is everything:

- Context is ONLY the parent job (`GET /job/{parentJobId}`) + its
  locked blueprint (`GET /result/{parentJobId}`) + the user's
  `continuationNote`. NEVER pull in other blueprints, other channels,
  or memory of other jobs — each blueprint's continuations stay in
  that blueprint's lane. If the parent blueprint is missing, say so
  and stop; do not improvise from the video alone.
- Output format (markdown, written back under the CONTINUATION job's
  own jobId — never under the parent's):
  1. **Judul (3 opsi)** — following the locked blueprint's title
     formula, one line why each fits; mark the recommended one.
  2. **Deskripsi video** — as a Markdown blockquote (`> ` per line),
     following the locked blueprint's description template.
  3. **Tag** — one comma-separated line, following the locked
     blueprint's tags/keywords.
  4. **Catatan thumbnail** — one line, only what the locked blueprint
     already says about the format.
- Same honesty rules as above, same no-citation rule. Deliver in chat
  briefly (recommended title + where the full material landed in the
  app), never the whole continuation text twice.

## Delivery

- Reply in the main chat, in Indonesian, "bro" register, short.
- One blueprint per jobId; dedupe on jobId (the hook never re-processes
  a jobId it already answered).
- If the bell rang but the Telegram file never arrived (partial success),
  build from the bell's stored job (`GET /job/:id`) — same template.
- If the job JSON is missing/empty, say so and ask the user to re-click;
  do not fabricate a blueprint.

// Engine + integration tests, run inside real Electron against the live proxy.
// Run: npm run test:electron
// Prints one line per test and exits 1 if anything fails. The harness app has
// its own userData dir (package name mw-metadata-tests), so history/export
// tests never touch the real app's data.
const { app } = require('electron')
const { existsSync, mkdirSync } = require('node:fs')
const { readFile, stat } = require('node:fs/promises')
const path = require('node:path')

const DIST = path.join(__dirname, '..', '..', 'dist-electron', 'electron', 'engine')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const results = []
async function test(name, fn) {
  const started = Date.now()
  try {
    await fn()
    results.push({ name, ok: true, ms: Date.now() - started })
    console.log(`PASS ${name} (${Date.now() - started}ms)`)
  } catch (err) {
    results.push({ name, ok: false, ms: Date.now() - started, error: err })
    console.log(`FAIL ${name}: ${err instanceof Error ? err.message : String(err)}`)
  }
}

function eq(actual, expected, label) {
  if (actual !== expected) {
    throw new Error(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`)
  }
}

function ok(value, label) {
  if (!value) throw new Error(`${label}: expected truthy, got ${JSON.stringify(value)}`)
}

function includes(haystack, needle, label) {
  if (typeof haystack === 'string' ? !haystack.includes(needle) : !haystack.includes(needle)) {
    throw new Error(`${label}: expected to include ${JSON.stringify(needle)}`)
  }
}

app.whenReady().then(async () => {
  const youtubeApi = await import(`file://${path.join(DIST, 'youtubeApi.js')}`)
  const services = await import(`file://${path.join(DIST, 'services.js')}`)
  const history = await import(`file://${path.join(DIST, 'history.js')}`)
  const exporter = await import(`file://${path.join(DIST, 'exporter.js')}`)
  const archive = await import(`file://${path.join(DIST, 'archive.js')}`)
  const snapshots = await import(`file://${path.join(DIST, 'snapshots.js')}`)
  const dna = await import(`file://${path.join(DIST, 'dna.js')}`)
  const blueprint = await import(`file://${path.join(DIST, 'blueprint.js')}`)
  const downloader = await import(`file://${path.join(DIST, 'downloader.js')}`)

  const { ApiError, apiErrorFromBody, getQuotaUser, pace } = youtubeApi
  const { lookupSingle, runBulk, runSearch, buildVideoSummary, buildAggregates, buildLocalizations, buildChannelSummary, buildPlaylistSummary } = services

  /* ---------------- error mapping (no network) ---------------- */
  await test('apiErrorFromBody maps quotaExceeded', () => {
    const err = apiErrorFromBody(403, {
      error: {
        message: 'Quota exceeded',
        errors: [{ reason: 'quotaExceeded', message: 'Quota exceeded' }],
      },
    })
    eq(err.code, 'quota_exceeded', 'code')
    eq(err.reason, 'quotaExceeded', 'reason')
    includes(err.message, 'quota', 'message')
  })

  await test('apiErrorFromBody maps a generic 400 with its reason', () => {
    const err = apiErrorFromBody(400, {
      error: { message: 'Bad part', errors: [{ reason: 'badPart', message: 'Bad part' }] },
    })
    eq(err.code, 'api_error', 'code')
    eq(err.reason, 'badPart', 'reason')
    eq(err.status, 400, 'status')
  })

  await test('apiErrorFromBody handles a missing body', () => {
    const err = apiErrorFromBody(500, null)
    eq(err.code, 'api_error', 'code')
    includes(err.message, '500', 'message mentions the status')
  })

  await test('ApiError.toServiceError round-trips code/reason/retryAfterMs', () => {
    const err = new ApiError('cooldown', 'Wait 2s', undefined, undefined, 2000)
    const se = err.toServiceError()
    eq(se.code, 'cooldown', 'code')
    eq(se.retryAfterMs, 2000, 'retryAfterMs')
  })

  await test('getQuotaUser is stable and 40 chars', async () => {
    const a = await getQuotaUser()
    const b = await getQuotaUser()
    eq(a, b, 'same value across calls')
    eq(a.length, 40, 'length')
  })

  await test('pace() enforces ~600 ms between calls', async () => {
    const t0 = Date.now()
    await pace()
    await pace()
    const elapsed = Date.now() - t0
    if (elapsed < 550) throw new Error(`only ${elapsed}ms elapsed`)
  })

  /* ---------------- Normal lookups (live proxy) ---------------- */
  let rickItem = null

  await test('lookupSingle finds a valid video with 10 parts', async () => {
    const r = await lookupSingle('https://youtu.be/dQw4w9WgXcQ')
    eq(r.found, true, 'found')
    eq(r.kind, 'video', 'kind')
    includes(r.summary.title, 'Never Gonna Give You Up', 'title')
    eq(r.partStatus.length, 10, 'partStatus length')
    ok(r.partStatus.filter((p) => p.found).length >= 9, 'at least 9 parts found')
    ok(r.summary.viewCount !== null, 'viewCount present')
    rickItem = r.item
  })

  await test('lookupSingle enforces the 3 s normal cooldown', async () => {
    const r = await lookupSingle('dQw4w9WgXcQ')
    eq(r.found, false, 'found')
    eq(r.error.code, 'cooldown', 'error code')
    ok(r.error.retryAfterMs > 0, 'retryAfterMs present')
    eq(r.partStatus.length, 0, 'empty partStatus on cooldown')
  })
  await sleep(3500)

  await test('lookupSingle invalid id -> not_found (private-video path)', async () => {
    const r = await lookupSingle('aaaaaaaaaaa')
    eq(r.found, false, 'found')
    eq(r.kind, 'video', 'kind')
    eq(r.error.code, 'not_found', 'error code')
    includes(r.error.message, 'private', 'message mentions private videos')
    eq(r.partStatus.length, 10, 'partStatus still lists all 10 parts')
    ok(r.partStatus.every((p) => p.found === false), 'all parts missing')
  })
  await sleep(3500)

  await test('lookupSingle garbage input -> invalid_input', async () => {
    const r = await lookupSingle('!!!not a url!!!')
    eq(r.found, false, 'found')
    eq(r.error.code, 'invalid_input', 'error code')
    eq(r.inputType, 'unknown', 'inputType')
  })
  await sleep(3500)

  await test('lookupSingle resolves @Google to a channel', async () => {
    const r = await lookupSingle('https://www.youtube.com/@Google')
    eq(r.found, true, 'found')
    eq(r.kind, 'channel', 'kind')
    eq(r.summary.title, 'Google', 'title')
    ok(Number(r.summary.subscriberCount) > 10_000_000, 'subscribers > 10M')
    ok(r.summary.uploadsPlaylistId.startsWith('UU'), 'uploads playlist id')
    eq(r.partStatus.length, 7, '7 channel parts')
  })
  await sleep(3500)

  await test('lookupSingle finds the Google uploads playlist', async () => {
    const r = await lookupSingle('https://www.youtube.com/playlist?list=UUK8sQmJBp8GCxrOtXWBpyEA')
    eq(r.found, true, 'found')
    eq(r.kind, 'playlist', 'kind')
    eq(r.summary.title, 'Uploads from Google', 'title')
    ok(r.summary.itemCount > 2000, 'itemCount > 2000')
    eq(r.partStatus.length, 4, '4 playlist parts')
  })
  await sleep(3500)

  await test('resolveUrl maps @Google to its channel id', async () => {
    const res = await youtubeApi.resolveUrl('https://www.youtube.com/@Google')
    eq(res.channelId, 'UCK8sQmJBp8GCxrOtXWBpyEA', 'channelId')
  })

  /* ---------------- summaries (no network) ---------------- */
  await test('buildVideoSummary flags disabled counts instead of zero', () => {
    const bare = buildVideoSummary({
      id: 'x',
      snippet: { title: 'T', channelTitle: 'C', publishedAt: '2020-01-01T00:00:00Z' },
    })
    eq(bare.viewCount, null, 'viewCount null when absent')
    eq(bare.likesDisabled, true, 'likesDisabled')
    eq(bare.viewsDisabled, true, 'viewsDisabled')
    eq(bare.commentsDisabled, true, 'commentsDisabled')
    const full = buildVideoSummary({
      id: 'x',
      snippet: { title: 'T' },
      statistics: { viewCount: '1', likeCount: '2', commentCount: '3' },
    })
    eq(full.likesDisabled, false, 'likes enabled when present')
    eq(full.viewCount, '1', 'viewCount kept as string')
  })

  await test('buildLocalizations maps the part to sorted entries with BCP47 names', () => {
    const item = {
      id: 'x',
      snippet: { title: 'T' },
      localizations: {
        id: { title: 'Judul', description: 'Deskripsi' },
        de: { title: 'Titel' },
        'pt-BR': { title: 'Título', description: 'Descrição' },
      },
    }
    const locs = buildLocalizations(item)
    eq(locs.length, 3, 'three entries')
    eq(locs[0].code, 'de', 'sorted by code')
    eq(locs[0].languageName, 'German / Germany', 'de resolves to German / Germany')
    eq(locs[0].title, 'Titel', 'de title kept')
    eq(locs[0].description, null, 'missing description is null')
    eq(locs[1].code, 'id', 'id second')
    eq(locs[1].languageName, 'Indonesian / Indonesia', 'id resolves')
    // Ported quirk, same as the original's lookup order: 'pt' matches country
    // PT (Portugal) before BR is tried, so pt-BR reads "Portuguese / Portugal".
    eq(locs[2].code, 'pt-BR', 'pt-BR third')
    eq(locs[2].languageName, 'Portuguese / Portugal', 'pt-BR resolves (ported quirk)')
    eq(buildLocalizations({ id: 'y', snippet: {} }).length, 0, 'missing part -> []')
    eq(
      buildLocalizations({ id: 'z', snippet: {}, localizations: 'nope' }).length,
      0,
      'malformed part -> []',
    )
    eq(buildVideoSummary(item).localizations.length, 3, 'video summary carries localizations')
    eq(
      buildChannelSummary({ ...item, snippet: { title: 'C' }, statistics: {} }).localizations.length,
      3,
      'channel summary carries localizations',
    )
    eq(
      buildPlaylistSummary({ ...item, snippet: { title: 'P' }, contentDetails: {} }).localizations
        .length,
      3,
      'playlist summary carries localizations',
    )
  })

  await test('buildAggregates counts tags, links and months', () => {
    const agg = buildAggregates([
      {
        id: 'a',
        snippet: {
          title: 'A',
          tags: ['lofi', 'chill'],
          description: 'see https://example.com/a',
          publishedAt: '2024-01-15T00:00:00Z',
        },
        statistics: {},
      },
      {
        id: 'b',
        snippet: {
          title: 'B',
          tags: ['lofi'],
          description: 'see https://example.com/a and https://example.com/b',
          publishedAt: '2024-02-15T00:00:00Z',
        },
        statistics: {},
      },
    ])
    eq(agg.tags[0].tag, 'lofi', 'top tag')
    eq(agg.tags[0].count, 2, 'top tag count')
    eq(agg.links.length, 3, 'links across both videos (deduped per video)')
    eq(agg.uploadFrequency.length, 2, 'two months')
    eq(agg.uploadFrequency[0].month, '2024-01', 'months sorted')
  })

  /* ---------------- Bulk + Search (live proxy) ---------------- */
  let bulkResult = null

  await test('runBulk mixes valid, duplicate and invalid lines', async () => {
    const lines = [
      'https://youtu.be/dQw4w9WgXcQ',
      'https://youtu.be/9bZkp7q19f0',
      'https://youtu.be/dQw4w9WgXcQ',
      'aaaaaaaaaaa',
    ]
    bulkResult = await runBulk('test-bulk-small', lines, { includeCreatedPlaylists: false }, () => {})
    eq(bulkResult.videoSummaries.length, 2, 'two videos')
    eq(bulkResult.unavailable.length, 1, 'one unavailable')
    eq(bulkResult.unavailable[0], 'aaaaaaaaaaa', 'unavailable id')
    eq(bulkResult.cancelled, false, 'not cancelled')
    ok(bulkResult.aggregates.tags.length > 0, 'tag aggregates present')
  })
  await sleep(15500)

  await test('runBulk cancel returns a partial result', async () => {
    const controller = new AbortController()
    const promise = runBulk(
      'test-bulk-cancel',
      ['https://www.youtube.com/channel/UCuAXFkgsw1L7xaCfnd5JJOw'],
      { includeCreatedPlaylists: false },
      () => {},
      controller.signal,
    )
    await sleep(2000)
    controller.abort()
    const r = await promise
    eq(r.cancelled, true, 'cancelled flag')
    ok(Array.isArray(r.videoSummaries), 'videoSummaries is an array')
  })
  await sleep(15500)

  await test('runSearch returns a page of results', async () => {
    const r = await runSearch(
      {
        q: 'lofi hip hop radio',
        order: 'relevance',
        safeSearch: 'moderate',
        duration: 'any',
        timeframe: 'any',
        relevanceLanguage: 'any',
        maxPages: 1,
        live: false,
        cc: false,
        hq: false,
        threeD: false,
        paid: false,
      },
      () => {},
      new AbortController().signal,
    )
    eq(r.videoSummaries.length, 50, '50 videos')
    ok(r.totalFound > 0, 'totalFound present')
    eq(r.pagesUsed, 1, 'pagesUsed')
    eq(r.cancelled, false, 'not cancelled')
  })

  await test('runSearch without a signal does not crash (optional-signal guard)', async () => {
    // Called inside the 15 s search cooldown on purpose: the point is that a
    // missing signal must not throw a TypeError — it returns a result object.
    const r = await runSearch(
      {
        q: 'lofi hip hop radio',
        order: 'relevance',
        safeSearch: 'moderate',
        duration: 'any',
        timeframe: 'any',
        relevanceLanguage: 'any',
        maxPages: 1,
        live: false,
        cc: false,
        hq: false,
        threeD: false,
        paid: false,
      },
      () => {},
    )
    ok(r && typeof r === 'object', 'returns a result object')
    eq(r.cancelled, false, 'not cancelled')
    eq(r.error?.code, 'cooldown', 'second search inside the cooldown window')
  })

  /* ---------------- History (isolated userData) ---------------- */
  await test('history records, searches, counts, deletes, clears', async () => {
    await history.clearHistory()
    await history.recordHistory({ kind: 'video', input: 'https://youtu.be/dQw4w9WgXcQ', title: 'Rick Astley test', meta: { found: true } })
    await history.recordHistory({ kind: 'channel', input: 'https://www.youtube.com/@Google', title: 'Google test' })
    await history.recordHistory({ kind: 'search', input: 'lofi hip hop radio', title: '50 video(s)', meta: { videos: 50, channels: 0, playlists: 0 } })
    const all = await history.listHistory('', 200)
    eq(all.length, 3, 'three rows')
    const filtered = await history.listHistory('rick', 200)
    eq(filtered.length, 1, 'search filter')
    const stats = await history.historyStats()
    eq(stats.entries, 3, 'entries')
    eq(stats.videos, 51, 'videos = 1 video row + 50 from search meta')
    await history.deleteHistory(all[0].id)
    eq((await history.listHistory('', 200)).length, 2, 'two rows after delete')
    await history.clearHistory()
    eq((await history.listHistory('', 200)).length, 0, 'empty after clear')
  })

  /* ---------------- "Kirim ke Muse" sent jobs (Phase 15) ---------------- */
  await test('muse jobs record, list, update result, leave the pending set', async () => {
    const now = new Date().toISOString()
    const parent = {
      jobId: 'muse-dQw4w9WgXcQ-20261130120000',
      videoId: 'dQw4w9WgXcQ',
      title: 'Rick Astley test',
      channelTitle: 'Rick Astley',
      source: 'video-page',
      kind: 'job',
      parentJobId: null,
      revisionNote: null,
      status: 'pending',
      blueprint: null,
      error: null,
      createdAt: now,
      updatedAt: now,
    }
    await history.recordMuseJob(parent)
    const revision = {
      ...parent,
      jobId: 'muse-dQw4w9WgXcQ-20261130120100',
      kind: 'revision',
      parentJobId: parent.jobId,
      revisionNote: 'ganti nama channelnya',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }
    await history.recordMuseJob(revision)
    const all = await history.listMuseJobs()
    ok(all.some((j) => j.jobId === parent.jobId && j.kind === 'job'), 'parent listed')
    ok(all.some((j) => j.jobId === revision.jobId && j.kind === 'revision'), 'revision listed')
    ok(all[0].createdAt >= all[all.length - 1].createdAt, 'newest first')
    const pending = await history.listPendingMuseJobs()
    ok(pending.some((j) => j.jobId === parent.jobId), 'parent pending before a result')
    ok(pending.some((j) => j.jobId === revision.jobId), 'revision pending too')
    await history.updateMuseJobResult(parent.jobId, {
      status: 'done',
      blueprint: '# Test blueprint',
      updatedAt: new Date().toISOString(),
    })
    const got = await history.getMuseJob(parent.jobId)
    eq(got.status, 'done', 'status updated')
    eq(got.blueprint, '# Test blueprint', 'blueprint stored')
    const pendingAfter = await history.listPendingMuseJobs()
    ok(!pendingAfter.some((j) => j.jobId === parent.jobId), 'done job leaves the pending set')
    ok(pendingAfter.some((j) => j.jobId === revision.jobId), 'revision still pending')
    // A 'working' update must not blank a stored blueprint.
    await history.updateMuseJobResult(revision.jobId, {
      status: 'working',
      updatedAt: new Date().toISOString(),
    })
    eq((await history.getMuseJob(revision.jobId)).status, 'working', 'revision working')
    await history.updateMuseJobResult(revision.jobId, {
      status: 'done',
      blueprint: '# Revised',
      updatedAt: new Date().toISOString(),
    })
    await history.updateMuseJobResult(revision.jobId, {
      status: 'working',
      updatedAt: new Date().toISOString(),
    })
    eq((await history.getMuseJob(revision.jobId)).blueprint, '# Revised', 'working update keeps the blueprint')
  })

  /* ---------------- "Kirim ke Muse" Phase 17: lock checklist, unlock clears, thread delete ---------------- */
  await test('muse jobs Phase 17: lock checklist, unlock clears, thread delete', async () => {
    const now = new Date().toISOString()
    const parent = {
      jobId: 'muse-xyz-20261202160000',
      videoId: 'xyz',
      title: 'Lock test',
      channelTitle: 'Ch',
      source: 'video-page',
      kind: 'job',
      parentJobId: null,
      revisionNote: null,
      status: 'done',
      blueprint: '# B',
      error: null,
      locked: false,
      lockedName: null,
      settingsConfirmed: false,
      createdAt: now,
      updatedAt: now,
    }
    await history.recordMuseJob(parent)
    eq((await history.getMuseJob(parent.jobId)).locked, false, 'unlocked by default')
    // Phase 17: the checklist is mandatory — a bare lock no longer works.
    eq(await history.setMuseJobLocked(parent.jobId, true), false, 'lock without a name fails')
    eq((await history.getMuseJob(parent.jobId)).locked, false, 'still unlocked after a failed lock')
    eq(
      await history.setMuseJobLocked(parent.jobId, true, 'BASSLINE MIDNIGHT', false),
      false,
      'lock without the settings tick fails',
    )
    eq(
      await history.setMuseJobLocked(parent.jobId, true, 'BASSLINE MIDNIGHT', true),
      true,
      'lock with name + settings tick succeeds',
    )
    const locked = await history.getMuseJob(parent.jobId)
    eq(locked.locked, true, 'locked stored')
    eq(locked.lockedName, 'BASSLINE MIDNIGHT', 'locked name stored')
    eq(locked.settingsConfirmed, true, 'settings tick stored')
    // Unlocking clears both, so a re-lock runs the checklist again.
    eq(await history.setMuseJobLocked(parent.jobId, false), true, 'unlock succeeds')
    const unlocked = await history.getMuseJob(parent.jobId)
    eq(unlocked.locked, false, 'unlocked stored')
    eq(unlocked.lockedName, null, 'unlock clears the name')
    eq(unlocked.settingsConfirmed, false, 'unlock clears the tick')
    // Re-locking with a different name stores the new one.
    eq(
      await history.setMuseJobLocked(parent.jobId, true, 'VELVET MIDNIGHT HOUSE', true),
      true,
      're-lock with a new name succeeds',
    )
    eq((await history.getMuseJob(parent.jobId)).lockedName, 'VELVET MIDNIGHT HOUSE', 'new name stored')
    // Follow-ups cannot be locked on their own.
    const cont = {
      ...parent,
      jobId: 'muse-xyz-20261202160100',
      kind: 'continuation',
      parentJobId: parent.jobId,
      revisionNote: 'video ke-2',
      status: 'pending',
      blueprint: null,
      locked: false,
      lockedName: null,
      settingsConfirmed: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }
    await history.recordMuseJob(cont)
    eq(
      await history.setMuseJobLocked(cont.jobId, true, 'BASSLINE MIDNIGHT', true),
      false,
      'a follow-up cannot be locked',
    )
    // Deleting one follow-up leaves the parent thread intact.
    eq(await history.deleteMuseJobThread(cont.jobId), true, 'continuation deleted')
    ok(await history.getMuseJob(parent.jobId), 'parent survives a follow-up delete')
    // Thread delete removes the parent and its children.
    await history.recordMuseJob(cont)
    eq(await history.deleteMuseJobThread(parent.jobId), true, 'thread deleted')
    eq(await history.getMuseJob(parent.jobId), null, 'parent gone')
    eq(await history.getMuseJob(cont.jobId), null, 'child gone too')
    eq(await history.deleteMuseJobThread('muse-nope-1'), false, 'unknown id deletes nothing')
  })

  /* ---------------- Export / Import ---------------- */
  await test('exportData writes JSON + CSV + ZIP; importDataFile reads the ZIP back', async () => {
    const tmpDir = path.join(app.getPath('temp'), 'mw-test-export')
    mkdirSync(tmpDir, { recursive: true })
    const res = await exporter.exportData(
      {
        label: 'test-bulk',
        videos: bulkResult.videos,
        channels: bulkResult.channels,
        playlists: bulkResult.playlists,
        unavailable: bulkResult.unavailable,
        raw: { name: 'bulk.json', data: { videos: bulkResult.videoSummaries.length } },
      },
      tmpDir,
    )
    ok(existsSync(res.zipPath), 'zip exists')
    for (const name of ['videos.json', 'channels.json', 'playlists.json', 'unavailable.json', 'videos.csv']) {
      ok(res.files.some((f) => f.endsWith(name)), `${name} written`)
    }
    const videosJson = JSON.parse(await readFile(path.join(res.dir, 'videos.json'), 'utf-8'))
    eq(videosJson.length, 2, 'videos.json has 2 videos')
    const csv = await readFile(path.join(res.dir, 'videos.csv'), 'utf-8')
    eq(csv.trim().split('\n').length, 3, 'videos.csv header + 2 rows')
    const imported = await exporter.importDataFile(res.zipPath)
    eq(imported.count, 3, 'imported lines: 2 videos + 1 unavailable')
    includes(imported.lines, 'https://youtu.be/dQw4w9WgXcQ', 'Rick Astley URL round-trips')
    // unavailable.json holds bare ids; they round-trip as bare ids (the Bulk
    // page accepts bare 11-char ids).
    includes(imported.lines, 'aaaaaaaaaaa', 'unavailable id round-trips')
    // Plain-JSON import of the same table.
    const jsonPath = path.join(res.dir, 'videos.json')
    const importedJson = await exporter.importDataFile(jsonPath)
    eq(importedJson.count, 2, 'JSON import gives 2 lines')
  })

  /* ---------------- Archive + Thumbnails ---------------- */
  await test('waybackForVideo finds page and thumbnail captures', async () => {
    const captures = await archive.waybackForVideo('dQw4w9WgXcQ')
    const page = captures.filter((c) => c.kind === 'page')
    const thumb = captures.filter((c) => c.kind === 'thumbnail')
    ok(page.length >= 100, `page captures >= 100 (got ${page.length})`)
    ok(thumb.length > 0, `thumbnail captures > 0 (got ${thumb.length})`)
    ok(captures[0].timestamp.length === 14, 'timestamp format')
  })

  await test('waybackForVideo with a nonsense id returns a list, not an error', async () => {
    // 'aaaaaaaaaaa' genuinely has archived captures (it is a common test
    // placeholder), so the assertion is only that garbage input never throws
    // and always yields an array.
    const captures = await archive.waybackForVideo('aaaaaaaaaaa')
    ok(Array.isArray(captures), 'returns an array')
  })

  await test('thumbnailVariants lists 12 variants; download saves a real file', async () => {
    await sleep(3500)
    const r = await lookupSingle('dQw4w9WgXcQ')
    const thumbs = (r.item.snippet.thumbnails ?? {})
    const variants = exporter.thumbnailVariants('dQw4w9WgXcQ', thumbs)
    eq(variants.length, 12, '12 variants')
    ok(variants.some((v) => v.key === 'maxres'), 'maxres present')
    ok(variants.some((v) => v.key === 'hq3'), 'hq3 present')
    const maxres = variants.find((v) => v.key === 'maxres')
    const saved = await exporter.downloadThumbnail(
      maxres.url,
      path.join(app.getPath('temp'), 'mw-test-thumbs'),
      'dQw4w9WgXcQ-maxres.jpg',
    )
    const info = await stat(saved)
    ok(info.size > 10000, `downloaded file > 10 KB (got ${info.size})`)
  })

  /* ---------------- DNA snapshots (Stage 7a) ---------------- */
  await test('dna channel limit defaults to 500 and persists a choice', async () => {
    eq(await history.getDnaChannelLimit('UCtest-limit'), '500', 'default 500')
    await history.setDnaChannelLimit('UCtest-limit', '100')
    eq(await history.getDnaChannelLimit('UCtest-limit'), '100', 'persisted 100')
    await history.setDnaChannelLimit('UCtest-limit', '500')
    eq(await history.getDnaChannelLimit('UCtest-limit'), '500', 'back to 500')
  })

  await test('createDnaSnapshot rolls back on a bad video row', async () => {
    const badSnapshot = {
      channelId: 'UCtest-rollback',
      channelTitle: 'T',
      takenAt: new Date().toISOString(),
      videoCount: 1,
      videosAnalyzed: 1,
      videosRequested: 1,
      videosUnavailable: 0,
      subscriberCount: null,
      viewCount: null,
      completeness: {
        capped: false,
        capValue: '500',
        playlistTotalResults: null,
        videosRequested: 1,
        videosAnalyzed: 1,
        videosUnavailable: 0,
      },
      dnaVersion: 'dna-v1',
      source: 'bulk',
      notes: null,
    }
    const badVideo = {
      videoId: null,
      title: 'T',
      publishedAt: null,
      durationSeconds: null,
      viewCount: null,
      likeCount: null,
      commentCount: null,
      categoryId: null,
      tags: [],
      description: null,
      thumbnailUrl: null,
      thumbnailResolution: null,
      thumbnailStatus: 'none',
    }
    let threw = false
    try {
      await history.createDnaSnapshot(badSnapshot, [badVideo], [])
    } catch {
      threw = true
    }
    ok(threw, 'bad row throws')
    eq(
      (await history.listDnaSnapshots('UCtest-rollback')).length,
      0,
      'no partial snapshot left behind',
    )
  })

  await test('takeDnaSnapshot captures @Google with limit 100', async () => {
    await sleep(3500)
    const res = await snapshots.takeDnaSnapshot(
      'dna-test-1',
      'https://www.youtube.com/@Google',
      '100',
      () => {},
    )
    ok(res.snapshot, `snapshot created (error: ${res.snapshot ? '' : res.error?.message ?? ''})`)
    const snap = res.snapshot
    eq(snap.channelId, 'UCK8sQmJBp8GCxrOtXWBpyEA', 'google channel id')
    ok(
      snap.videosAnalyzed > 0 && snap.videosAnalyzed <= 100,
      `analyzed within cap (got ${snap.videosAnalyzed})`,
    )
    eq(snap.completeness.capped, true, 'capped at 100 of a bigger playlist')
    ok((snap.completeness.playlistTotalResults ?? 0) > 100, 'playlist total > cap')
    const vids = await history.getDnaSnapshotVideos(snap.id)
    eq(vids.length, snap.videosAnalyzed, 'stored rows match analyzed count')
    ok(vids.some((v) => v.thumbnailUrl), 'thumbnail URLs stored')
    const feats = await history.getDnaSnapshotFeatures(snap.id, 'dna-v1')
    ok(feats.length > 20, `features cached (got ${feats.length})`)
    ok(feats.some((f) => f.kind === 'keyword'), 'keyword rows cached')
    ok(
      feats.some((f) => f.kind === 'stat' && f.key === 'videos_analyzed'),
      'videos_analyzed stat cached',
    )
    const listed = await history.listDnaSnapshots('UCK8sQmJBp8GCxrOtXWBpyEA')
    ok(listed.some((s) => s.id === snap.id), 'snapshot listed')
    ok(await history.deleteDnaSnapshot(snap.id), 'delete ok')
    eq(await history.getDnaSnapshot(snap.id), null, 'gone after delete')
    eq((await history.getDnaSnapshotVideos(snap.id)).length, 0, 'videos cascade-deleted')
    eq((await history.getDnaSnapshotFeatures(snap.id, 'dna-v1')).length, 0, 'features cascade-deleted')
  })

  /* ---------------- DNA compare (Stage 7b) ---------------- */
  const dnaRow = (over) => ({
    videoId: 'x',
    title: null,
    publishedAt: null,
    durationSeconds: null,
    viewCount: null,
    likeCount: null,
    commentCount: null,
    categoryId: null,
    tags: [],
    description: null,
    thumbnailUrl: null,
    thumbnailResolution: null,
    thumbnailStatus: 'none',
    ...over,
  })
  const dnaSnap = (channelId, takenAt, n) => ({
    channelId,
    channelTitle: 'T',
    takenAt,
    videoCount: n,
    videosAnalyzed: n,
    videosRequested: n,
    videosUnavailable: 0,
    subscriberCount: '1000',
    viewCount: '10000',
    completeness: {
      capped: false,
      capValue: '500',
      playlistTotalResults: n,
      videosRequested: n,
      videosAnalyzed: n,
      videosUnavailable: 0,
    },
    dnaVersion: 'dna-v1',
    source: 'bulk',
    notes: null,
  })

  await test('dna compare stores a 12-section report for two synthetic snapshots', async () => {
    const rowsA = [0, 1, 2, 3].map((i) =>
      dnaRow({
        videoId: `ca${i}`,
        title: `Lofi Hip Hop Radio — Beats to Relax ${i}`,
        publishedAt: `2026-10-0${1 + i}T00:00:00Z`,
        durationSeconds: 3600,
        viewCount: String(100 * (i + 1)),
        likeCount: '10',
        commentCount: '1',
        categoryId: '10',
        tags: ['lofi'],
        description: 'A lofi mix.',
      }),
    )
    const rowsB = [0, 1, 2, 3].map((i) =>
      dnaRow({
        videoId: `cb${i}`,
        title: `Jazz Night Live ${i}`,
        publishedAt: `2026-11-0${1 + i}T00:00:00Z`,
        durationSeconds: 45,
        viewCount: String(2000 + i * 100),
        likeCount: '20',
        commentCount: '2',
        categoryId: '22',
        tags: ['jazz'],
        description: 'Jazz live.',
        thumbnailStatus: 'fallback',
        thumbnailResolution: 'high',
      }),
    )
    const idA = await history.createDnaSnapshot(
      dnaSnap('UCtest-compare', '2026-11-01T00:00:00Z', 4),
      rowsA,
      dna.flattenFeatures(dna.extractFeatures(rowsA, '2026-11-01T00:00:00Z')),
    )
    const idB = await history.createDnaSnapshot(
      dnaSnap('UCtest-compare', '2026-11-15T00:00:00Z', 4),
      rowsB,
      dna.flattenFeatures(dna.extractFeatures(rowsB, '2026-11-15T00:00:00Z')),
    )
    const res = await snapshots.compareDnaSnapshots(idA, idB)
    ok(res.report, `report built (error: ${res.error?.message ?? ''})`)
    eq(res.alreadyExisted, false, 'first compare stores a new report')
    ok(res.savedId > 0, 'saved id returned')
    eq(res.report.sections.length, 12, '12 sections')
    ok(res.report.blueprintInput, 'blueprint handoff present')
    ok(['follow', 'differentiate', 'avoid'].includes(res.report.blueprintInput.recommendation))
    const again = await snapshots.compareDnaSnapshots(idB, idA)
    eq(again.alreadyExisted, true, 'same pair twice returns the stored report')
    eq(again.savedId, res.savedId, 'same saved id')
    eq(again.report.summary, res.report.summary, 'deterministic summary')
    const reports = await history.listDnaReports('UCtest-compare')
    eq(reports.length, 1, 'one stored report')
    const got = await history.getDnaReport(res.savedId)
    eq(got.id, res.savedId, 'report readable by id')
    const events = await history.listDnaEvents('UCtest-compare')
    ok(events.length >= 1, `major-change events recorded (got ${events.length})`)
    eq(events[0].snapshotId, idB, 'events attach to the newer snapshot')
    const errSame = await snapshots.compareDnaSnapshots(idA, idA)
    ok(errSame.error, 'same snapshot rejected')
    const errMissing = await snapshots.compareDnaSnapshots(999998, 999999)
    ok(errMissing.error, 'missing snapshot rejected')
    ok(await history.deleteDnaReport(res.savedId), 'report deleted')
    eq(await history.getDnaReport(res.savedId), null, 'gone after delete')
    await history.deleteDnaSnapshot(idA)
    await history.deleteDnaSnapshot(idB)
  })

  await test('dna blueprint generates steps + markdown from a stored report', async () => {
    const rowsA = [0, 1, 2, 3].map((i) =>
      dnaRow({
        videoId: `ba${i}`,
        title: `Lofi Hip Hop Radio — Beats to Relax ${i}`,
        publishedAt: `2026-10-0${1 + i}T00:00:00Z`,
        durationSeconds: 3600,
        viewCount: String(100 * (i + 1)),
        likeCount: '10',
        commentCount: '1',
        categoryId: '10',
        tags: ['lofi'],
        description: 'A lofi mix.',
      }),
    )
    const rowsB = [0, 1, 2, 3].map((i) =>
      dnaRow({
        videoId: `bb${i}`,
        title: `Jazz Night Live ${i}`,
        publishedAt: `2026-11-0${1 + i}T00:00:00Z`,
        durationSeconds: 45,
        viewCount: String(2000 + i * 100),
        likeCount: '20',
        commentCount: '2',
        categoryId: '22',
        tags: ['jazz'],
        description: 'Jazz live.',
        thumbnailStatus: 'fallback',
        thumbnailResolution: 'high',
      }),
    )
    const idA = await history.createDnaSnapshot(
      dnaSnap('UCtest-blueprint', '2026-11-01T00:00:00Z', 4),
      rowsA,
      dna.flattenFeatures(dna.extractFeatures(rowsA, '2026-11-01T00:00:00Z')),
    )
    const idB = await history.createDnaSnapshot(
      dnaSnap('UCtest-blueprint', '2026-11-15T00:00:00Z', 4),
      rowsB,
      dna.flattenFeatures(dna.extractFeatures(rowsB, '2026-11-15T00:00:00Z')),
    )
    const res = await snapshots.compareDnaSnapshots(idA, idB)
    ok(res.report, `report built (error: ${res.error?.message ?? ''})`)
    const stored = await history.getDnaReport(res.savedId)
    ok(stored, 'report readable from the store')
    const bp = blueprint.generateBlueprint(stored)
    eq(bp.channelId, 'UCtest-blueprint', 'blueprint channel')
    eq(bp.reportId, res.savedId, 'blueprint report id')
    ok(bp.steps.length >= 1, `at least one step (got ${bp.steps.length})`)
    ok(bp.steps.some((s) => /snapshot/i.test(s.title)), 'third-snapshot step present')
    ok(bp.steps.every((s) => s.why.length > 0), 'every step has a why')
    includes(bp.markdown, '# Channel Blueprint — UCtest-blueprint', 'doc title')
    includes(bp.markdown, '## Action plan', 'doc action plan')
    includes(bp.markdown, '## Honest limits', 'doc limits')
    ok(bp.limitations.length >= 1, 'limitations travel with the blueprint')
    eq(await history.getDnaReport(999997), null, 'missing report reads as null')
    await history.deleteDnaSnapshot(idA)
    await history.deleteDnaSnapshot(idB)
    eq(await history.getDnaReport(res.savedId), null, 'report cascade-deleted with its snapshots')
  })

  /* ---------- YouTube Downloader (Phase 12) ---------- */
  await test('downloader binaries resolve on this machine (Linux dev yt-dlp + system ffmpeg/node)', () => {
    const bins = downloader.resolveBinaries()
    ok(bins.ytdlp.endsWith('bin/linux/yt-dlp'), `yt-dlp at ${bins.ytdlp}`)
    ok(bins.ffmpeg.length > 0, `ffmpeg at ${bins.ffmpeg}`)
    ok(bins.node !== null, `node at ${bins.node}`)
    ok(bins.downloadsDir.length > 0, `downloads dir ${bins.downloadsDir}`)
  })

  await test('downloader getVideoInfo fetches Rick Astley with a real format list', async () => {
    const info = await downloader.getVideoInfo('https://youtu.be/dQw4w9WgXcQ')
    eq(info.id, 'dQw4w9WgXcQ', 'video id')
    includes(info.title, 'Never Gonna Give You Up', 'title')
    eq(info.durationSeconds, 213, 'duration 3:33')
    ok(info.videoFormats.length >= 5, `${info.videoFormats.length} video formats`)
    ok(info.audioFormats.length >= 3, `${info.audioFormats.length} audio formats`)
    ok(info.videoFormats.some((f) => f.height === 1080), '1080p offered')
    ok(info.videoFormats[0].id === 'best', 'best entry first')
    ok(info.audioFormats[0].id === '140', 'best audio first')
  })

  await test('downloader getVideoInfo rejects a non-YouTube URL without spawning yt-dlp', async () => {
    let caught = null
    try {
      await downloader.getVideoInfo('https://example.com/not-a-video')
    } catch (err) {
      caught = err
    }
    ok(caught !== null, 'an error was thrown')
    eq(caught?.code, 'invalid_url', 'invalid_url code')
  })

  await test('downloader searchVideos returns entries via ytsearch (no API quota)', async () => {
    const results = await downloader.searchVideos('lofi hip hop radio', 3)
    ok(results.length >= 1, `${results.length} result(s)`)
    ok(results.every((r) => r.id.length > 0 && r.title.length > 0), 'every entry has id + title')
    ok(results.every((r) => r.url.includes('youtu')), 'every entry links back to YouTube')
  })

  await test('downloader start + cancel kills a 1080p download mid-flight', async () => {
    const events = []
    const jobId = `harness-cancel-${Date.now()}`
    const promise = downloader.startDownload({
      jobId,
      url: 'https://youtu.be/dQw4w9WgXcQ',
      options: {
        mode: 'video',
        formatSelector: '270+140/b',
        rangeStartSeconds: null,
        rangeEndSeconds: null,
        subtitles: false,
        subtitleLang: 'en',
        outputFormat: 'auto',
        customOptions: '',
      },
      onProgress: (p) => events.push(p),
    })
    // Let it get past 'starting' into real downloading, then cancel.
    // Startup (player challenge + fragment setup) can take a while, so
    // wait for an actual downloading event instead of a fixed sleep.
    let waitedMs = 0
    while (!events.some((p) => p.status === 'downloading') && waitedMs < 25000) {
      await sleep(500)
      waitedMs += 500
    }
    ok(events.some((p) => p.status === 'downloading'), 'saw downloading progress before cancel')
    eq(downloader.cancelDownload(jobId), true, 'cancel reports a running job')
    let caught = null
    try {
      await promise
    } catch (err) {
      caught = err
    }
    ok(caught !== null, 'the download promise rejects on cancel')
    eq(caught?.code, 'cancelled', 'cancelled code')
    ok(events.some((p) => p.status === 'downloading'), 'saw downloading progress before cancel')
    ok(events.some((p) => p.status === 'cancelled'), 'saw the cancelled event')
    eq(downloader.cancelDownload(jobId), false, 'a second cancel reports nothing running')
  })

  await test('dna compare on two live @Google snapshots (100 vs 250)', async () => {
    await sleep(3500)
    const resA = await snapshots.takeDnaSnapshot(
      'dna-cmp-a',
      'https://www.youtube.com/@Google',
      '100',
      () => {},
    )
    const resB = await snapshots.takeDnaSnapshot(
      'dna-cmp-b',
      'https://www.youtube.com/@Google',
      '250',
      () => {},
    )
    ok(resA.snapshot, `snapshot A taken (error: ${resA.error?.message ?? ''})`)
    ok(resB.snapshot, `snapshot B taken (error: ${resB.error?.message ?? ''})`)
    const cmp = await snapshots.compareDnaSnapshots(resA.snapshot.id, resB.snapshot.id)
    ok(cmp.report, `report built (error: ${cmp.error?.message ?? ''})`)
    eq(cmp.report.sections.length, 12, '12 sections on live data')
    ok(
      cmp.report.limitations.some((l) => l.includes('wider window')),
      'different limits flagged as a window artifact',
    )
    ok(cmp.savedId > 0, 'live report stored')
    await history.deleteDnaSnapshot(resA.snapshot.id)
    await history.deleteDnaSnapshot(resB.snapshot.id)
    eq(await history.getDnaReport(cmp.savedId), null, 'report cascade-deleted with its snapshots')
  })

  await test('dna snapshot profile + events are readable for the tracker', async () => {
    const rowsA = [0, 1, 2, 3].map((i) =>
      dnaRow({
        videoId: `pa${i}`,
        title: `Lofi Hip Hop Radio — Beats to Relax ${i}`,
        publishedAt: `2026-10-0${1 + i}T00:00:00Z`,
        durationSeconds: 3600,
        viewCount: String(100 * (i + 1)),
        likeCount: '10',
        commentCount: '1',
        categoryId: '10',
        tags: ['lofi'],
        description: 'A lofi mix.',
      }),
    )
    const rowsB = [0, 1, 2, 3].map((i) =>
      dnaRow({
        videoId: `pb${i}`,
        title: `Jazz Night Live ${i}`,
        publishedAt: `2026-11-0${1 + i}T00:00:00Z`,
        durationSeconds: 45,
        viewCount: String(2000 + i * 100),
        likeCount: '20',
        commentCount: '2',
        categoryId: '22',
        tags: ['jazz'],
        description: 'Jazz live.',
        thumbnailStatus: 'fallback',
        thumbnailResolution: 'high',
      }),
    )
    const idA = await history.createDnaSnapshot(
      dnaSnap('UCtest-profile', '2026-11-01T00:00:00Z', 4),
      rowsA,
      dna.flattenFeatures(dna.extractFeatures(rowsA, '2026-11-01T00:00:00Z')),
    )
    const idB = await history.createDnaSnapshot(
      dnaSnap('UCtest-profile', '2026-11-15T00:00:00Z', 4),
      rowsB,
      dna.flattenFeatures(dna.extractFeatures(rowsB, '2026-11-15T00:00:00Z')),
    )
    const profile = await snapshots.getDnaSnapshotProfile(idA)
    ok(profile, 'profile returned for a snapshot')
    eq(profile.keywords[0].key, 'lofi', 'top keyword read from the cache')
    eq(profile.categories[0].name, 'Music', 'category name resolved in the profile')
    eq(await snapshots.getDnaSnapshotProfile(999999), null, 'missing snapshot → null profile')
    const cmp = await snapshots.compareDnaSnapshots(idA, idB)
    ok(cmp.report, 'compare stored')
    const events = await history.listDnaEvents('UCtest-profile')
    ok(events.length >= 1, `events listed for the channel (got ${events.length})`)
    eq(events[0].snapshotId, idB, 'events attach to the newer snapshot')
    await history.deleteDnaSnapshot(idA)
    await history.deleteDnaSnapshot(idB)
  })

  /* ---------------- "Kirim ke Muse" (Phase 14) ---------------- */
  const museSend = await import(`file://${path.join(DIST, 'museSend.js')}`)

  await test('museSend buildMuseJob maps a summary to the exact job contract', () => {
    const job = museSend.buildMuseJob(
      {
        id: 'dQw4w9WgXcQ',
        title: 'Rick Astley - Never Gonna Give You Up',
        channelId: 'UCuAXFkgsw1L7xaCfnd5JJOw',
        channelTitle: 'Rick Astley',
        publishedAt: '2009-10-25T06:57:20Z',
        description: 'Official video.',
        durationIso: 'PT3M33S',
        durationText: '3:33',
        viewCount: '1700000000',
        likeCount: '18000000',
        commentCount: '2800000',
        likesDisabled: false,
        viewsDisabled: false,
        commentsDisabled: false,
        categoryId: '10',
        categoryName: 'Music',
        tags: ['Rick Astley'],
        defaultLanguage: 'en',
        defaultLanguageName: 'English',
        defaultAudioLanguage: 'en',
        defaultAudioLanguageName: 'English',
        privacyStatus: 'public',
        liveBroadcastContent: 'none',
        thumbnails: { maxres: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg' },
        localizations: [],
      },
      { appVersion: '0.14.0', source: 'video-page', now: new Date('2026-11-30T15:04:05.000Z') },
    )
    eq(job.jobId, 'muse-dQw4w9WgXcQ-20261130150405', 'jobId')
    eq(job.app, 'bringas-metadata', 'app')
    eq(job.video.durationSeconds, 213, 'durationSeconds')
    eq(job.video.thumbnails[0].width, 1280, 'maxres width')
    eq(job.video.thumbnails[0].height, 720, 'maxres height')
    ok(!('localizations' in job.video), 'empty localizations omitted')
  })

  await test('museSend sendMuseJob rings the bell then Telegram (mock fetch)', async () => {
    const job = museSend.buildMuseJob(
      {
        id: 'dQw4w9WgXcQ',
        title: 'T',
        channelId: null,
        channelTitle: null,
        publishedAt: null,
        description: null,
        durationIso: null,
        durationText: null,
        viewCount: null,
        likeCount: null,
        commentCount: null,
        likesDisabled: true,
        viewsDisabled: true,
        commentsDisabled: true,
        categoryId: null,
        categoryName: null,
        tags: [],
        defaultLanguage: null,
        defaultLanguageName: null,
        defaultAudioLanguage: null,
        defaultAudioLanguageName: null,
        privacyStatus: null,
        liveBroadcastContent: null,
        thumbnails: {},
        localizations: [],
      },
      { appVersion: '0.14.0', source: 'search-page', now: new Date('2026-11-30T15:04:05.000Z') },
    )
    const calls = []
    const mockFetch = async (url, init) => {
      calls.push({ url, init })
      if (String(url).includes('/ring')) {
        return new Response(JSON.stringify({ ok: true, jobId: job.jobId }), { status: 200 })
      }
      return new Response(JSON.stringify({ ok: true, result: {} }), { status: 200 })
    }
    const result = await museSend.sendMuseJob(
      job,
      { botToken: 'FAKE', chatId: '1', workerUrl: 'https://bell.test', bellKey: 'FAKE-KEY' },
      mockFetch,
    )
    eq(result.ok, true, 'ok')
    eq(result.worker, 'sent', 'worker sent')
    eq(result.telegram, 'sent', 'telegram sent')
    eq(calls.length, 2, 'two calls, bell first')
    ok(calls[0].url.endsWith('/ring'), 'first call is the bell')
    const doc = calls[1].init.body.get('document')
    eq(doc.name, 'metadata-dQw4w9WgXcQ.json', 'telegram filename')
  })

  await test('museSend sendMuseJob aborts before Telegram when the bell fails', async () => {
    const job = museSend.buildMuseJob(
      {
        id: 'dQw4w9WgXcQ',
        title: 'T',
        channelId: null,
        channelTitle: null,
        publishedAt: null,
        description: null,
        durationIso: null,
        durationText: null,
        viewCount: null,
        likeCount: null,
        commentCount: null,
        likesDisabled: true,
        viewsDisabled: true,
        commentsDisabled: true,
        categoryId: null,
        categoryName: null,
        tags: [],
        defaultLanguage: null,
        defaultLanguageName: null,
        defaultAudioLanguage: null,
        defaultAudioLanguageName: null,
        privacyStatus: null,
        liveBroadcastContent: null,
        thumbnails: {},
        localizations: [],
      },
      { appVersion: '0.14.0', source: 'video-page', now: new Date('2026-11-30T15:04:05.000Z') },
    )
    const calls = []
    const mockFetch = async (url, init) => {
      calls.push({ url, init })
      throw new Error('bell down')
    }
    const result = await museSend.sendMuseJob(
      job,
      { botToken: 'FAKE', chatId: '1', workerUrl: 'https://bell.test', bellKey: 'FAKE-KEY' },
      mockFetch,
    )
    eq(result.ok, false, 'not ok')
    eq(result.worker, 'failed', 'worker failed')
    eq(result.telegram, 'skipped', 'telegram skipped')
    eq(calls.length, 1, 'Telegram never called')
  })

  const failed = results.filter((r) => !r.ok)
  console.log(`\n${results.length - failed.length}/${results.length} passed`)
  if (failed.length > 0) {
    console.log('FAILED: ' + failed.map((f) => f.name).join(' | '))
  }
  app.exit(failed.length > 0 ? 1 : 0)
}).catch((err) => {
  console.error('HARNESS ERROR', err)
  app.exit(2)
})

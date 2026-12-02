// Unit tests for the pure engine modules (no Electron, no network).
// Run: npm run test:unit
// Imports target the compiled output in dist-electron/ — run `npm run build` first.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  determineInput,
  isValidVideoId,
  isValidChannelId,
  parseQuery,
  parseIsoDuration,
  formatIsoDuration,
  sortObject,
  safeFileName,
  idx,
  normalizeRatio,
  chunk,
} from '../dist-electron/electron/engine/input.js'
import {
  YT_CATEGORIES,
  ytCategoryLookup,
  iso639Lookup,
  iso3166Lookup,
  bcp47Lookup,
  formatBcp47,
} from '../dist-electron/electron/engine/translators.js'
import {
  VIDEO_PARTS,
  CHANNEL_PARTS,
  PLAYLIST_PARTS,
  BULK_VIDEO_PARTS,
  VIDEO_PARTS_PARAM,
  CHANNEL_PARTS_PARAM,
  partStatusFor,
} from '../dist-electron/electron/engine/parts.js'
import { formatWib, formatWibTime } from '../dist-electron/shared/format.js'
import {
  tokenizeTitle,
  titleTemplate,
  durationSeconds,
  durationBucket,
  bestThumbnail,
  extractFeatures,
  flattenFeatures,
  profileFromRows,
} from '../dist-electron/electron/engine/dna.js'
import {
  compareBundles,
  resolveBundle,
} from '../dist-electron/electron/engine/dnaCompare.js'
import {
  buildBlueprintSteps,
  generateBlueprint,
  blueprintToMarkdown,
} from '../dist-electron/electron/engine/blueprint.js'
import {
  DownloaderError,
  formatBytes,
  isCancelledClose,
  parseDownloadProgressLine,
  parseFormats,
  tokenizeOptions,
  validateCustomOptions,
} from '../dist-electron/electron/engine/downloaderFormats.js'
import {
  buildMuseContinuationJob,
  buildMuseJob,
  buildMuseRevisionJob,
  buildTelegramCaption,
  fetchMuseResult,
  sendMuseJob,
} from '../dist-electron/electron/engine/museSend.js'
import { handleBellRequest } from '../worker/bell.mjs'
import { renderMarkdown } from '../dist-electron/shared/markdown.js'
import {
  cleanBlueprintText,
  extractChannelNameOptions,
  extractSectionCopy,
  extractThumbnailBrief,
  splitBlueprintSections,
} from '../dist-electron/shared/blueprint.js'
import { readFileSync } from 'node:fs'

test('formatWib converts UTC timestamps to WIB (UTC+7)', () => {
  // Rick Astley was published 2009-10-25T06:57:20Z = 13:57 WIB.
  assert.equal(formatWib('2009-10-25T06:57:20Z'), '25 Oct 2009, 13:57 WIB')
  // Midnight UTC is 07:00 WIB the same day; 17:00 UTC rolls to the next day.
  assert.equal(formatWib('2024-01-01T00:00:00Z'), '01 Jan 2024, 07:00 WIB')
  assert.equal(formatWib('2024-01-01T17:30:00Z'), '02 Jan 2024, 00:30 WIB')
  assert.equal(formatWibTime('2009-10-25T06:57:20Z'), '13:57 WIB')
  assert.equal(formatWib(null), null)
  assert.equal(formatWib(undefined), null)
  assert.equal(formatWib('not a date'), null)
  assert.equal(formatWibTime(''), null)
})

test('determineInput classifies video inputs', () => {
  const cases = [
    ['https://youtu.be/dQw4w9WgXcQ', 'video_id', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s', 'video_id', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/shorts/dQw4w9WgXcQ', 'video_id', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/embed/dQw4w9WgXcQ', 'video_id', 'dQw4w9WgXcQ'],
    ['dQw4w9WgXcQ', 'video_id', 'dQw4w9WgXcQ'],
    ['aaaaaaaaaaa', 'video_id', 'aaaaaaaaaaa'],
  ]
  for (const [input, type, value] of cases) {
    const parsed = determineInput(input)
    assert.equal(parsed.type, type, input)
    assert.equal(parsed.value, value, input)
  }
})

test('determineInput classifies playlist / channel / vanity inputs', () => {
  const playlist = determineInput('https://www.youtube.com/playlist?list=UUK8sQmJBp8GCxrOtXWBpyEA')
  assert.equal(playlist.type, 'playlist_id')
  assert.equal(playlist.value, 'UUK8sQmJBp8GCxrOtXWBpyEA')
  assert.equal(determineInput('UCuAXFkgsw1L7xaCfnd5JJOw').type, 'channel_id')
  assert.equal(determineInput('https://www.youtube.com/channel/UCuAXFkgsw1L7xaCfnd5JJOw').type, 'channel_id')
  assert.equal(determineInput('https://www.youtube.com/@Google').type, 'channel_handle')
  assert.equal(determineInput('https://www.youtube.com/user/Google').type, 'channel_user')
  assert.equal(determineInput('https://www.youtube.com/c/Google').type, 'channel_custom')
  assert.equal(determineInput('hello world').type, 'unknown')
  assert.equal(determineInput('').type, 'unknown')
  assert.equal(determineInput('   ').type, 'unknown')
})

test('isValidVideoId / isValidChannelId (original regex quirks preserved)', () => {
  assert.equal(isValidVideoId('dQw4w9WgXcQ'), true)
  assert.equal(isValidVideoId('short'), false)
  assert.equal(isValidVideoId(''), false)
  assert.equal(isValidVideoId(null), false)
  // The original regex is intentionally NOT anchored: a valid id anywhere in
  // the string matches. Ported faithfully — do not "fix" this.
  assert.equal(isValidVideoId('xxdQw4w9WgXcQyy'), true)
  assert.equal(isValidChannelId('UCuAXFkgsw1L7xaCfnd5JJOw'), true)
  assert.equal(isValidChannelId('UCshort'), false)
  assert.equal(isValidChannelId('dQw4w9WgXcQ'), false)
})

test('parseQuery reads query strings', () => {
  assert.deepEqual(parseQuery('?v=abc12345678&list=PLxyz'), {
    v: 'abc12345678',
    list: 'PLxyz',
  })
  assert.deepEqual(parseQuery('v=abc&list=PLxyz'), { v: 'abc', list: 'PLxyz' })
  assert.deepEqual(parseQuery('v=abc&v=def'), { v: 'def' })
  // Quirk, same as the original: an empty string yields one empty pair.
  assert.deepEqual(parseQuery(''), { '': '' })
})

test('ISO 8601 durations format like the original', () => {
  assert.equal(formatIsoDuration('PT1H2M3S'), '1h 2m 3s')
  assert.equal(formatIsoDuration('PT3M33S'), '3m 33s')
  assert.equal(formatIsoDuration('P1DT2H'), '1 days 2h')
  assert.equal(formatIsoDuration('PT0S'), '0s')
  assert.equal(formatIsoDuration(null), null)
  assert.deepEqual(parseIsoDuration('PT1H2M3S'), {
    years: 0,
    months: 0,
    days: 0,
    hours: 1,
    minutes: 2,
    seconds: 3,
    milliseconds: 0,
  })
})

test('sortObject / safeFileName / idx / normalizeRatio / chunk', () => {
  assert.deepEqual(Object.keys(sortObject({ b: 1, a: 2 })), ['a', 'b'])
  assert.equal(safeFileName('a/b:c*d?e"f<g>h|i'), 'abcdefghi')
  assert.equal(safeFileName('plain-name_1'), 'plain-name_1')
  assert.equal(idx(['a', 'b'], { a: { b: 42 } }), 42)
  assert.equal(idx(['a', 'missing'], { a: {} }), null)
  assert.equal(idx(['a'], null), null)
  assert.deepEqual(normalizeRatio(1920, 1080), { a: 16, b: 9 })
  assert.deepEqual(normalizeRatio(100, 100), { a: 1, b: 1 })
  assert.deepEqual(chunk([1, 2, 3, 4, 5, 6, 7], 3), [[1, 2, 3], [4, 5, 6], [7]])
  assert.deepEqual(chunk([], 50), [])
  assert.deepEqual(chunk([1, 2], 50), [[1, 2]])
})

test('translators: categories, languages, countries, BCP 47', () => {
  assert.equal(YT_CATEGORIES.length, 32)
  assert.equal(ytCategoryLookup('10'), 'Music')
  assert.equal(ytCategoryLookup(10), 'Music')
  assert.equal(ytCategoryLookup('999'), null)
  assert.equal(ytCategoryLookup(null), null)
  assert.equal(iso639Lookup('en')?.name, 'English')
  assert.equal(iso639Lookup('id')?.name, 'Indonesian')
  assert.equal(iso639Lookup('xx'), null)
  // The original table has duplicate `nl` / `ro` rows; first match wins.
  assert.equal(typeof iso639Lookup('nl')?.name, 'string')
  assert.equal(typeof iso639Lookup('ro')?.name, 'string')
  // ISO 3166 official names — "United States of America (the)" is the table's
  // literal entry, not a bug.
  assert.equal(iso3166Lookup('US')?.name, 'United States of America (the)')
  assert.equal(iso3166Lookup('ID')?.name, 'Indonesia')
  assert.equal(iso3166Lookup('XX'), null)
  assert.equal(formatBcp47(bcp47Lookup('en-US')), 'English / United States of America (the)')
  // 'id' is both a language code (Indonesian) and a country code (Indonesia);
  // the lookup returns both, so the formatted form joins them.
  assert.equal(formatBcp47(bcp47Lookup('id')), 'Indonesian / Indonesia')
  assert.equal(formatBcp47(bcp47Lookup(null)), '')
})

test('parts: lists and per-part found/missing status', () => {
  assert.equal(VIDEO_PARTS.length, 10)
  assert.equal(CHANNEL_PARTS.length, 7)
  assert.equal(PLAYLIST_PARTS.length, 4)
  assert.ok(VIDEO_PARTS.some((p) => p.part === 'player'))
  assert.ok(!BULK_VIDEO_PARTS.includes('player'))
  assert.equal(VIDEO_PARTS_PARAM.split(',').length, 10)
  assert.ok(CHANNEL_PARTS_PARAM.startsWith('id,'))

  const empty = partStatusFor(VIDEO_PARTS, null)
  assert.equal(empty.length, 10)
  assert.ok(empty.every((p) => p.found === false))

  const snippetOnly = partStatusFor(VIDEO_PARTS, { snippet: { title: 'x' } })
  assert.equal(snippetOnly.find((p) => p.part === 'snippet')?.found, true)
  assert.equal(snippetOnly.find((p) => p.part === 'statistics')?.found, false)
})

test('dna: tokenizeTitle drops stopwords and numbers', () => {
  const tokens = tokenizeTitle('Top 10 Lofi Hip Hop Beats to Relax dan Study')
  assert.ok(tokens.includes('lofi'))
  assert.ok(tokens.includes('hip'))
  assert.ok(tokens.includes('beats'))
  assert.ok(!tokens.includes('to'), 'english stopword dropped')
  assert.ok(!tokens.includes('dan'), 'indonesian stopword dropped')
  assert.ok(!tokens.includes('10'), 'numbers dropped')
  assert.deepEqual(tokenizeTitle(null), [])
})

test('dna: titleTemplate reduces a title to its formula skeleton', () => {
  assert.equal(titleTemplate('Top 10 "Best" Lofi (2024)'), 'top # "…" lofi (…)')
  assert.equal(titleTemplate('Why Cats Sleep All Day?'), 'why cats sleep all day?')
  assert.equal(titleTemplate(null), '')
})

test('dna: durationSeconds and durationBucket', () => {
  assert.equal(durationSeconds('PT1H2M3S'), 3723)
  assert.equal(durationSeconds('PT45S'), 45)
  assert.equal(durationSeconds(null), null)
  assert.equal(durationBucket(30), 'shorts')
  assert.equal(durationBucket(120), 'short')
  assert.equal(durationBucket(600), 'medium')
  assert.equal(durationBucket(3600), 'long')
  assert.equal(durationBucket(null), 'unknown')
})

test('dna: bestThumbnail prefers maxres, then the highest available', () => {
  assert.deepEqual(bestThumbnail({ maxres: 'm', high: 'h' }), {
    url: 'm',
    resolution: 'maxres',
    status: 'maxres',
  })
  assert.deepEqual(bestThumbnail({ high: 'h', medium: 'md' }), {
    url: 'h',
    resolution: 'high',
    status: 'fallback',
  })
  assert.deepEqual(bestThumbnail({}), { url: null, resolution: null, status: 'none' })
})

test('dna: extractFeatures + flattenFeatures on a 4-video fixture', () => {
  const base = {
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
  const videos = [
    {
      ...base,
      videoId: 'a',
      title: 'Lofi Hip Hop Radio — Beats to Relax',
      publishedAt: '2024-01-01T00:00:00Z',
      durationSeconds: 3600,
      viewCount: '100',
      likeCount: '10',
      commentCount: '1',
      categoryId: '10',
      tags: ['lofi', 'chill'],
      description: 'Relax now https://example.com',
    },
    {
      ...base,
      videoId: 'b',
      title: 'Lofi Hip Hop Radio — Beats to Study',
      publishedAt: '2024-01-08T00:00:00Z',
      durationSeconds: 3600,
      viewCount: '200',
      likeCount: '20',
      commentCount: '2',
      categoryId: '10',
      tags: ['lofi'],
      description: 'Study',
    },
    {
      ...base,
      videoId: 'c',
      title: 'Jazz Night Live',
      publishedAt: '2024-01-15T00:00:00Z',
      durationSeconds: 300,
      viewCount: '300',
      likeCount: '30',
      commentCount: '3',
      categoryId: '10',
      description: '',
    },
    {
      ...base,
      videoId: 'd',
      title: 'Shorts Clip',
      publishedAt: '2024-01-22T00:00:00Z',
      durationSeconds: 45,
      viewCount: '400',
      likeCount: '40',
      commentCount: '4',
      categoryId: '22',
      description: '',
    },
  ]
  const profile = extractFeatures(videos, '2024-02-01T00:00:00Z')
  assert.equal(profile.dnaVersion, 'dna-v1')
  assert.equal(profile.videosAnalyzed, 4)
  assert.equal(profile.keywords[0].key, 'lofi')
  assert.equal(profile.keywords[0].count, 4)
  assert.equal(profile.categories.find((c) => c.key === '10')?.count, 3)
  assert.equal(profile.categories.find((c) => c.key === '10')?.share, 0.75)
  assert.equal(profile.durationMedianSeconds, 1950)
  assert.equal(profile.durationBuckets.find((b) => b.key === 'long')?.count, 2)
  assert.equal(profile.durationBuckets.find((b) => b.key === 'shorts')?.count, 1)
  assert.ok(Math.abs((profile.cadence.videosPerWeek ?? 0) - 4 / 3) < 0.01)
  assert.equal(profile.cadence.medianGapDays, 7)
  assert.equal(profile.cadence.weekday[1], 4)
  assert.equal(profile.performance.medianViews, 250)
  assert.equal(profile.performance.medianLikes, 25)
  assert.equal(profile.performance.medianComments, 2.5)
  assert.equal(profile.performance.recentMedianViews, 250)
  assert.equal(profile.performance.recentVideos, 4)
  assert.equal(profile.titleFlags.questions, 0)
  assert.equal(profile.descriptionPatterns.withLinks, 1)

  const rows = flattenFeatures(profile)
  assert.ok(rows.length > 20, `expected many feature rows, got ${rows.length}`)
  assert.ok(rows.some((r) => r.kind === 'keyword' && r.key === 'lofi' && r.valueNum === 4))
  assert.ok(
    rows.some((r) => r.kind === 'stat' && r.key === 'videos_analyzed' && r.valueNum === 4),
  )
})

test('dna: profileFromRows round-trips the cached features', () => {
  const base = {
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
  const videos = [
    {
      ...base,
      videoId: 'a',
      title: 'Lofi Hip Hop Radio — Beats to Relax',
      publishedAt: '2024-01-01T00:00:00Z',
      durationSeconds: 3600,
      viewCount: '100',
      likeCount: '10',
      commentCount: '1',
      categoryId: '10',
      tags: ['lofi', 'chill'],
      description: 'Relax now https://example.com',
    },
    {
      ...base,
      videoId: 'b',
      title: 'Lofi Hip Hop Radio — Beats to Study',
      publishedAt: '2024-01-08T00:00:00Z',
      durationSeconds: 3600,
      viewCount: '200',
      likeCount: '20',
      commentCount: '2',
      categoryId: '10',
      tags: ['lofi'],
      description: 'Study',
    },
  ]
  const profile = extractFeatures(videos, '2024-02-01T00:00:00Z')
  const rebuilt = profileFromRows(flattenFeatures(profile), 2, 'dna-v1')
  assert.equal(rebuilt.keywords[0].key, 'lofi')
  assert.equal(rebuilt.keywords[0].count, 4)
  assert.equal(rebuilt.categories[0].key, '10')
  assert.equal(rebuilt.categories[0].share, 1)
  assert.equal(rebuilt.durationMedianSeconds, 3600)
  assert.equal(rebuilt.performance.medianViews, 150)
  assert.equal(rebuilt.videosAnalyzed, 2)
})

test('dna: compareBundles finds the lofi-to-jazz pivot', () => {
  const row = (over) => ({
    viewCount: null,
    likeCount: null,
    commentCount: null,
    categoryId: null,
    tags: [],
    description: null,
    thumbnailUrl: null,
    thumbnailResolution: null,
    thumbnailStatus: 'maxres',
    ...over,
  })
  const snap = (id, takenAt, n) => ({
    id,
    channelId: 'UCtest',
    channelTitle: 'Test Channel',
    takenAt,
    videoCount: String(n),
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
  const bundle = (snapshot, videos) => {
    const profile = extractFeatures(videos, snapshot.takenAt)
    return resolveBundle({ snapshot, videos, features: flattenFeatures(profile) })
  }

  const datesA = [
    '2026-09-26T00:00:00Z',
    '2026-10-03T00:00:00Z',
    '2026-10-10T00:00:00Z',
    '2026-10-17T00:00:00Z',
    '2026-10-24T00:00:00Z',
    '2026-10-31T00:00:00Z',
  ]
  const videosA = [
    'Relax',
    'Study',
    'Sleep',
    'Focus',
    'Chill',
    'Read',
  ].map((word, i) =>
    row({
      videoId: `a${i}`,
      title: `Lofi Hip Hop Radio — Beats to ${word}`,
      publishedAt: datesA[i],
      durationSeconds: 3600,
      viewCount: String(100 * (i + 1)),
      likeCount: '10',
      commentCount: '1',
      categoryId: '10',
      tags: i % 2 === 0 ? ['lofi', 'chill'] : ['lofi'],
      description: 'A lofi mix.',
    }),
  )

  const cities = ['New Orleans', 'Chicago', 'Paris', 'Tokyo', 'London']
  const videosB = cities.map((city, i) =>
    row({
      videoId: `b${i}`,
      title: `Jazz Night Live in ${city}`,
      publishedAt: `2026-11-0${3 + i * 2}T00:00:00Z`,
      durationSeconds: 45,
      viewCount: String(2000 + i * 200),
      likeCount: '20',
      commentCount: '2',
      categoryId: '22',
      tags: i % 2 === 0 ? ['jazz', 'night'] : ['jazz'],
      description: 'Jazz live https://example.com\n00:00 Intro',
      thumbnailStatus: 'fallback',
      thumbnailResolution: 'high',
    }),
  )
  videosB.push(
    row({
      videoId: 'b5',
      title: 'Lofi Hip Hop Radio — Beats to Relax',
      publishedAt: '2026-11-13T00:00:00Z',
      durationSeconds: 3600,
      viewCount: '3000',
      likeCount: '30',
      commentCount: '3',
      categoryId: '10',
      tags: ['lofi'],
      description: 'A lofi mix.',
      thumbnailStatus: 'fallback',
      thumbnailResolution: 'high',
    }),
  )

  const a = bundle(snap(1, '2026-11-01T00:00:00Z', 6), videosA)
  const b = bundle(snap(2, '2026-11-15T00:00:00Z', 6), videosB)
  assert.equal(a.profileSource, 'cache')
  assert.equal(b.profileSource, 'cache')

  const report = compareBundles(a, b)
  assert.equal(report.sections.length, 12, 'exactly the brief’s 12 sections')
  assert.deepEqual(
    report.sections.map((s) => s.key),
    [
      'executive-summary',
      'major-changes',
      'strategy-shifts',
      'emerging',
      'declining',
      'keywords',
      'titles',
      'publishing',
      'thumbnails',
      'interpretation',
      'opportunities',
      'actions',
    ],
  )
  const text = JSON.stringify(report)
  assert.ok(text.includes('jazz'), 'emerging keyword jazz is reported')
  assert.ok(text.includes('lofi'), 'declining keyword lofi is reported')
  assert.ok(report.trendNote.includes('Single-interval'), '2-snapshot rule is labeled')
  assert.ok(!text.includes('growing') || text.includes('Single-interval'), 'no bare trend language without the label')

  const major = report.sections.find((s) => s.key === 'major-changes')
  assert.ok(major.findings.length >= 4, `expected several major changes, got ${major.findings.length}`)
  assert.ok(major.findings.some((f) => f.id.startsWith('category-')), 'category shift in major changes')
  assert.ok(major.findings.some((f) => f.id.startsWith('duration-')), 'format shift in major changes')
  assert.ok(major.findings.some((f) => f.id === 'cadence'), 'cadence shift in major changes')
  assert.ok(major.findings.some((f) => f.id === 'median-views'), 'performance shift in major changes')

  const shifts = report.sections.find((s) => s.key === 'strategy-shifts')
  assert.ok(shifts.findings.some((f) => f.id === 'shift-niche'), 'niche shift inferred')
  assert.ok(shifts.findings.some((f) => f.id === 'shift-format'), 'format shift inferred')
  assert.ok(shifts.findings.some((f) => f.id === 'shift-schedule'), 'schedule shift inferred')
  assert.ok(shifts.findings.some((f) => f.id === 'shift-keyword-focus'), 'keyword focus shift inferred')
  assert.ok(shifts.findings.every((f) => f.class === 'INFERRED'), 'shifts are INFERRED, never OBSERVED')

  const emerging = report.sections.find((s) => s.key === 'emerging')
  assert.ok(emerging.findings.some((f) => f.id === 'emerging-jazz'), 'jazz emerging')
  const declining = report.sections.find((s) => s.key === 'declining')
  assert.ok(declining.findings.some((f) => f.id === 'declining-lofi'), 'lofi declining')

  const bp = report.blueprintInput
  assert.equal(bp.channel_id, 'UCtest')
  assert.deepEqual(bp.compared_snapshots, ['2026-11-01', '2026-11-15'])
  assert.ok(bp.niche_shift.from.includes('Music'), 'niche from Music')
  assert.ok(bp.niche_shift.to.includes('People'), 'niche to People & Blogs')
  assert.ok(['follow', 'differentiate', 'avoid'].includes(bp.recommendation))
  assert.equal(bp.recommendation, 'follow', 'recent views up sharply + emerging topics → follow')
  assert.ok(bp.recommendation_reason.length > 20)

  for (const section of report.sections) {
    for (const f of section.findings) {
      assert.ok(['OBSERVED', 'INFERRED', 'RECOMMENDED'].includes(f.class), `finding ${f.id} has a class`)
      assert.ok(['high', 'medium', 'low'].includes(f.confidence), `finding ${f.id} has confidence`)
      assert.ok(f.limitations.length > 0, `finding ${f.id} carries limitations`)
      assert.equal(f.sampleSize, 6)
      assert.deepEqual(f.sourceSnapshotIds, [1, 2])
      assert.ok(f.magnitude >= 0 && f.magnitude <= 1, `finding ${f.id} magnitude in range`)
    }
  }
})

test('dna: compareBundles refuses invalid pairs and reports no-change', () => {
  const row = (over) => ({
    viewCount: null,
    likeCount: null,
    commentCount: null,
    categoryId: '10',
    tags: [],
    description: null,
    thumbnailUrl: null,
    thumbnailResolution: null,
    thumbnailStatus: 'maxres',
    ...over,
  })
  const snap = (id, channelId, takenAt) => ({
    id,
    channelId,
    channelTitle: 'T',
    takenAt,
    videoCount: '2',
    videosAnalyzed: 2,
    videosRequested: 2,
    videosUnavailable: 0,
    subscriberCount: '100',
    viewCount: '1000',
    completeness: {
      capped: false,
      capValue: '500',
      playlistTotalResults: 2,
      videosRequested: 2,
      videosAnalyzed: 2,
      videosUnavailable: 0,
    },
    dnaVersion: 'dna-v1',
    source: 'bulk',
    notes: null,
  })
  const videos = [
    row({ videoId: 'x1', title: 'Lofi Mix One', publishedAt: '2026-10-01T00:00:00Z', durationSeconds: 3600, viewCount: '100' }),
    row({ videoId: 'x2', title: 'Lofi Mix Two', publishedAt: '2026-10-08T00:00:00Z', durationSeconds: 3600, viewCount: '200' }),
  ]
  const bundle = (snapshot) => {
    const profile = extractFeatures(videos, snapshot.takenAt)
    return resolveBundle({ snapshot, videos, features: flattenFeatures(profile) })
  }
  const a = bundle(snap(1, 'UCtest', '2026-11-01T00:00:00Z'))
  const bSame = bundle(snap(1, 'UCtest', '2026-11-08T00:00:00Z'))
  const bOtherChannel = bundle(snap(2, 'UCother', '2026-11-08T00:00:00Z'))
  const bOlder = bundle(snap(2, 'UCtest', '2026-10-01T00:00:00Z'))
  const bLater = bundle(snap(2, 'UCtest', '2026-11-08T00:00:00Z'))

  assert.throws(() => compareBundles(a, bSame), /itself/)
  assert.throws(() => compareBundles(a, bOtherChannel), /different channels/)
  assert.throws(() => compareBundles(a, bOlder), /newer than/)

  const noChange = compareBundles(a, bLater)
  const major = noChange.sections.find((s) => s.key === 'major-changes')
  assert.equal(major.findings.length, 0, 'identical profiles → no major changes')
  const exec = noChange.sections.find((s) => s.key === 'executive-summary')
  assert.ok(exec.findings.some((f) => f.id === 'exec-no-change'), 'no-change is stated, not invented')
})

/* ---------------- Blueprint Generator (Phase 3, Stage 11a) ---------------- */

const blueprintFinding = (over) => ({
  id: 'f1',
  class: 'RECOMMENDED',
  title: 'Test finding',
  detail: 'Detail.',
  magnitude: 0.5,
  evidence: ['Evidence one.'],
  confidence: 'high',
  limitations: ['Single-interval observation.'],
  sampleSize: 4,
  sourceSnapshotIds: [1, 2],
  ...over,
})

const blueprintReport = (over = {}) => ({
  id: 7,
  channelId: 'UCtest',
  snapshotAId: 1,
  snapshotBId: 2,
  createdAt: '2026-11-15T00:00:00Z',
  dnaVersion: 'dna-v1',
  intervalLabel: 'single',
  trendNote: 'Two snapshots can only say "B differs from A".',
  summary: 'Lofi to jazz pivot.',
  sections: [
    {
      key: 'opportunities',
      title: 'Opportunities',
      findings: [
        blueprintFinding({
          id: 'opp-1',
          title: 'Jazz shorts are outperforming the channel median',
          detail: 'Make more jazz shorts.',
          evidence: ['3 jazz shorts beat the median views.'],
        }),
      ],
    },
    {
      key: 'actions',
      title: 'Recommended actions',
      findings: [
        blueprintFinding({
          id: 'act-1',
          title: 'Publish the next batch as jazz shorts',
          detail: 'Ship 3 jazz shorts this week.',
          evidence: ['Jazz shorts median 2500 vs lofi 300.'],
        }),
        blueprintFinding({
          id: 'act-2',
          title: 'Take a third snapshot in 7–14 days',
          detail: 'A third snapshot shows whether the pivot holds.',
          evidence: ['Two snapshots cannot show a trend.'],
        }),
      ],
    },
  ],
  blueprintInput: {
    channel_id: 'UCtest',
    compared_snapshots: ['2026-11-01', '2026-11-15'],
    positioning_now: 'Jazz channel (60%), mostly shorts, led by keywords jazz, night, live',
    niche_shift: {
      from: 'Music (80%)',
      to: 'Music (60%)',
      evidence: ['Top category A: Music 80%', 'Top category B: Music 60%'],
    },
    proven_patterns: ['lofi'],
    emerging_patterns: ['jazz', 'night'],
    declining_patterns: ['lofi'],
    opportunities: ['Jazz shorts are outperforming the channel median'],
    recommendation: 'follow',
    recommendation_reason: 'Recent median views rose while jazz emerged.',
  },
  limitations: ['Two snapshots can only say "B differs from A" — trend needs a third.'],
  ...over,
})

test('blueprint: steps come from the report itself, nothing invented', () => {
  const bp = generateBlueprint(blueprintReport())
  assert.equal(bp.channelId, 'UCtest')
  assert.equal(bp.reportId, 7)
  assert.equal(bp.recommendation, 'follow')
  const titles = bp.steps.map((s) => s.title)
  assert.ok(titles.includes('Jazz shorts are outperforming the channel median'), 'opportunity step')
  assert.ok(titles.includes('Publish the next batch as jazz shorts'), 'action step')
  assert.ok(titles.includes('Take a third snapshot in 7–14 days'), 'snapshot step kept once')
  assert.equal(titles.filter((t) => /snapshot/i.test(t)).length, 1, 'snapshot step not duplicated')
  const emerging = bp.steps.find((s) => s.source === 'emerging')
  assert.ok(emerging, 'emerging step exists on a follow verdict')
  assert.ok(emerging.title.includes('jazz'), 'emerging step names the pattern')
  const declining = bp.steps.find((s) => s.source === 'declining')
  assert.ok(declining, 'declining step exists')
  assert.ok(declining.title.includes('lofi'), 'declining step names the pattern')
  assert.ok(bp.steps.length <= 8, 'steps capped at 8')
  // Every step cites its source evidence.
  for (const s of bp.steps) {
    assert.ok(s.why.length > 0, `step "${s.title}" has a why`)
    assert.ok(s.detail.length > 0, `step "${s.title}" has a detail`)
  }
  // The Markdown document carries the same content.
  assert.ok(bp.markdown.includes('# Channel Blueprint — UCtest'), 'doc title')
  assert.ok(bp.markdown.includes('## Recommendation'), 'doc recommendation section')
  assert.ok(bp.markdown.includes('FOLLOW'), 'doc verdict')
  assert.ok(bp.markdown.includes('## Action plan'), 'doc action plan')
  assert.ok(bp.markdown.includes('- [ ]'), 'doc checklist items')
  assert.ok(bp.markdown.includes('## Honest limits'), 'doc limits section')
  assert.ok(bp.markdown.includes('Two snapshots can only say'), 'doc keeps the single-interval limit')
  assert.equal(blueprintToMarkdown(bp), bp.markdown, 'markdown is deterministic')
})

test('blueprint: an avoid verdict skips the emerging step', () => {
  const report = blueprintReport()
  report.blueprintInput = { ...report.blueprintInput, recommendation: 'avoid' }
  const bp = generateBlueprint(report)
  assert.equal(bp.steps.some((s) => s.source === 'emerging'), false, 'no emerging step on avoid')
  assert.ok(bp.steps.some((s) => s.source === 'declining'), 'declining step still present')
})

test('blueprint: an empty report still yields the snapshot step and honest limits', () => {
  const report = blueprintReport({
    sections: [],
    blueprintInput: {
      channel_id: 'UCtest',
      compared_snapshots: ['2026-11-01', '2026-11-15'],
      positioning_now: 'Positioning could not be read from this snapshot.',
      niche_shift: { from: '—', to: '—', evidence: [] },
      proven_patterns: [],
      emerging_patterns: [],
      declining_patterns: [],
      opportunities: [],
      recommendation: 'differentiate',
      recommendation_reason: 'No clear verdict from one interval.',
    },
  })
  const steps = buildBlueprintSteps(report)
  assert.equal(steps.length, 1, 'only the standing snapshot step')
  assert.equal(steps[0].title, 'Take a third snapshot in 7–14 days')
  const bp = generateBlueprint(report)
  assert.ok(bp.markdown.includes('No emerging pattern in this interval.'), 'empty patterns stated, not invented')
  assert.ok(bp.markdown.includes('No evidence-gated opportunity in this interval.'), 'empty opportunities stated')
})

/* ---------------- Downloader format parser (Phase 12) ---------------- */

const rickAstleyJ = JSON.parse(
  readFileSync(new URL('./fixtures/rick-astley-j.json', import.meta.url), 'utf8'),
)

test('downloader: parseFormats turns a real -J dump into picker entries', () => {
  const { videoFormats, audioFormats } = parseFormats(rickAstleyJ)
  // Best entry first, then one entry per height, tallest first.
  assert.equal(videoFormats[0].id, 'best', 'best entry first')
  assert.equal(videoFormats[0].selector, 'bv*+ba/b', 'best selector merges best video + audio')
  const heights = videoFormats.slice(1).map((f) => f.height)
  assert.deepEqual(heights, [...heights].sort((a, b) => b - a), 'heights tallest first')
  assert.ok(heights.includes(1080), '1080p offered')
  assert.ok(heights.includes(2160), '2160p offered')
  assert.ok(heights.includes(144), 'lowest height offered')
  for (const f of videoFormats.slice(1)) {
    assert.equal(f.kind, 'video')
    assert.equal(f.ext, 'mp4', 'video entries are mp4 (merge cleanly with m4a)')
    assert.ok(f.selector.endsWith('+140/b'), `video ${f.id} merges with best audio 140`)
    assert.ok(f.estimatedBytes !== null && f.estimatedBytes > 0, `video ${f.id} has an estimated size`)
    assert.ok(f.sizeLabel.startsWith('~'), `video ${f.id} shows a human size`)
  }
  const v1080 = videoFormats.find((f) => f.height === 1080)
  assert.equal(v1080.codec, 'AVC', '1080p picks the AVC stream')
  assert.ok(v1080.sizeLabel.endsWith('MB'), '1080p size in MB')
  // Audio entries: best bitrate first, all audio-only.
  assert.equal(audioFormats[0].id, '140', 'best audio is 140 (m4a)')
  const abrs = audioFormats.map((f) => Number(f.label.split(' ')[0]))
  assert.deepEqual(abrs, [...abrs].sort((a, b) => b - a), 'audio sorted by bitrate desc')
  for (const f of audioFormats) {
    assert.equal(f.kind, 'audio')
    assert.equal(f.height, null)
    assert.equal(f.selector, f.id, 'audio selector is the bare format id')
  }
  // No combined formats in the dump — the parser never invents one.
  assert.ok(videoFormats.every((f) => f.selector.includes('+') || f.id === 'best'), 'every video entry is a merge pair')
})

test('downloader: parseFormats on empty input yields empty lists, not a crash', () => {
  assert.deepEqual(parseFormats({}), { videoFormats: [], audioFormats: [] })
  assert.deepEqual(parseFormats({ formats: [] }), { videoFormats: [], audioFormats: [] })
  assert.deepEqual(parseFormats({ duration: 213, formats: [{ format_id: '18', ext: 'mp4', vcodec: 'avc1', acodec: 'mp4a', height: 360, tbr: 500 }] }), {
    videoFormats: [],
    audioFormats: [],
  }, 'a combined format is NOT offered as a video-only merge pair')
})

test('downloader: custom options are tokenized and the denylist holds', () => {
  assert.deepEqual(tokenizeOptions('--sponsorblock-remove all'), ['--sponsorblock-remove', 'all'])
  assert.deepEqual(tokenizeOptions('--sponsorblock-remove "all,chapter"'), ['--sponsorblock-remove', 'all,chapter'])
  assert.deepEqual(validateCustomOptions('--sponsorblock-remove all'), ['--sponsorblock-remove', 'all'])
  assert.deepEqual(validateCustomOptions(''), [])
  for (const bad of [
    '--exec echo hi',
    '--exec-after-download rm -rf /',
    '--cookies cookies.txt',
    '--cookies-from-browser chrome',
    '--username bob --password secret',
    '--config-location ~/.config',
    '--batch-file list.txt',
    '--output /tmp/evil.mp4',
    '-o /tmp/evil.mp4',
    '--format 137',
    '-f 137',
    '--ffmpeg-location /tmp',
    '--js-runtime node:/tmp/node',
    '--skip-download',
    '--simulate',
    '--dump-json',
  ]) {
    assert.throws(
      () => validateCustomOptions(bad),
      (err) => err instanceof DownloaderError && err.code === 'blocked_option',
      `"${bad}" must be blocked`,
    )
  }
})

test('downloader: formatBytes + progress line parsing', () => {
  assert.equal(formatBytes(null), 'unknown size')
  assert.equal(formatBytes(0), 'unknown size')
  assert.equal(formatBytes(1024), '~1.0 KB')
  assert.equal(formatBytes(80911999 + 3449447), '~80.5 MB')
  const parsed = parseDownloadProgressLine('[download]  45.2% of 1.23GiB at 2.10MiB/s ETA 00:30')
  assert.ok(parsed, 'progress line parses')
  assert.equal(parsed.percent, 45.2)
  assert.equal(parsed.totalBytes, Math.round(1.23 * 1024 ** 3))
  assert.equal(parsed.speedLabel, '2.10MiB/s')
  assert.equal(parsed.etaLabel, '00:30')
  assert.equal(parseDownloadProgressLine('[download] Destination: /tmp/x.mp4'), null, 'non-progress line ignored')
  assert.equal(parseDownloadProgressLine('[Merger] Merging formats into "x.mp4"'), null, 'merger line ignored')
})

/* ---------------- "Kirim ke Muse" (Phase 14) ---------------- */

const MUSE_SUMMARY_FULL = {
  id: 'dQw4w9WgXcQ',
  title: 'Rick Astley - Never Gonna Give You Up (Official Video) (4K Remaster)',
  channelId: 'UCuAXFkgsw1L7xaCfnd5JJOw',
  channelTitle: 'Rick Astley',
  publishedAt: '2009-10-25T06:57:20Z',
  description: 'The official video for "Never Gonna Give You Up".',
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
  tags: ['Rick Astley', 'Never Gonna Give You Up'],
  defaultLanguage: 'en',
  defaultLanguageName: 'English',
  defaultAudioLanguage: 'en',
  defaultAudioLanguageName: 'English',
  privacyStatus: 'public',
  liveBroadcastContent: 'none',
  thumbnails: {
    default: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/default.jpg',
    medium: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg',
    high: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    standard: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/sddefault.jpg',
    maxres: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg',
  },
  localizations: [
    { code: 'id', languageName: 'Indonesian / Indonesia', title: 'Judul ID', description: 'Deskripsi ID' },
  ],
}

const MUSE_SUMMARY_BARE = {
  id: 'aaaaaaaaaaa',
  title: null,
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
}

const MUSE_NOW = new Date('2026-11-30T15:04:05.000Z')
const MUSE_SETTINGS = {
  botToken: 'FAKE-BOT-TOKEN-FOR-TESTS',
  chatId: '123456789',
  workerUrl: 'https://hydra-bell.test.workers.dev',
  bellKey: 'FAKE-BELL-KEY-FOR-TESTS',
}

test('museSend: buildMuseJob maps a full summary to the exact job contract', () => {
  const job = buildMuseJob(MUSE_SUMMARY_FULL, { appVersion: '0.14.0', source: 'video-page', now: MUSE_NOW })
  assert.equal(job.jobId, 'muse-dQw4w9WgXcQ-20261130150405', 'jobId format muse-<id>-<yyyymmddHHMMSS>')
  assert.equal(job.app, 'bringas-metadata', 'app')
  assert.equal(job.appVersion, '0.14.0', 'appVersion')
  assert.equal(job.createdAt, '2026-11-30T15:04:05.000Z', 'createdAt ISO')
  assert.equal(job.source, 'video-page', 'source')
  assert.equal(job.video.videoId, 'dQw4w9WgXcQ', 'videoId')
  assert.equal(job.video.url, 'https://youtu.be/dQw4w9WgXcQ', 'url')
  assert.equal(job.video.title, MUSE_SUMMARY_FULL.title, 'title kept')
  assert.equal(job.video.description, MUSE_SUMMARY_FULL.description, 'description kept')
  assert.deepEqual(job.video.tags, ['Rick Astley', 'Never Gonna Give You Up'], 'tags kept')
  assert.equal(job.video.categoryId, '10', 'categoryId')
  assert.equal(job.video.category, 'Music', 'category name')
  assert.equal(job.video.defaultLanguage, 'en', 'defaultLanguage')
  assert.equal(job.video.defaultAudioLanguage, 'en', 'defaultAudioLanguage')
  assert.equal(job.video.publishedAt, '2009-10-25T06:57:20Z', 'publishedAt')
  assert.equal(job.video.duration, 'PT3M33S', 'duration ISO kept')
  assert.equal(job.video.durationSeconds, 213, 'durationSeconds parsed')
  assert.equal(job.video.viewCount, '1700000000', 'viewCount stays a string (engine form)')
  assert.equal(job.video.likeCount, '18000000', 'likeCount')
  assert.equal(job.video.commentCount, '2800000', 'commentCount')
  assert.equal(job.video.channelId, 'UCuAXFkgsw1L7xaCfnd5JJOw', 'channelId')
  assert.equal(job.video.channelTitle, 'Rick Astley', 'channelTitle')
  assert.equal(job.video.thumbnails.length, 5, 'all 5 thumbnail variants')
  assert.equal(job.video.thumbnails[0].url, MUSE_SUMMARY_FULL.thumbnails.maxres, 'maxres first')
  assert.deepEqual(
    job.video.thumbnails.map((t) => [t.width, t.height]),
    [[1280, 720], [640, 480], [480, 360], [320, 180], [120, 90]],
    'fixed YouTube sizes per variant',
  )
  assert.equal(job.video.localizations.length, 1, 'localizations carried')
  assert.equal(job.video.localizations[0].code, 'id', 'localization code')
})

test('museSend: buildMuseJob omits fields the engine did not return', () => {
  const job = buildMuseJob(MUSE_SUMMARY_BARE, { appVersion: '0.14.0', source: 'search-page', now: MUSE_NOW })
  assert.equal(job.jobId, 'muse-aaaaaaaaaaa-20261130150405', 'jobId')
  assert.equal(job.source, 'search-page', 'source')
  assert.deepEqual(Object.keys(job.video).sort(), ['url', 'videoId'], 'only videoId + url survive')
  for (const missing of ['title', 'description', 'tags', 'categoryId', 'category', 'defaultLanguage', 'defaultAudioLanguage', 'publishedAt', 'duration', 'durationSeconds', 'viewCount', 'likeCount', 'commentCount', 'thumbnails', 'channelId', 'channelTitle', 'localizations']) {
    assert.ok(!(missing in job.video), `${missing} is omitted, not null-filled`)
  }
})

test('museSend: Telegram caption keeps title + URL + jobId and caps at 1024 chars', () => {
  const job = buildMuseJob(MUSE_SUMMARY_FULL, { appVersion: '0.14.0', source: 'video-page', now: MUSE_NOW })
  const caption = buildTelegramCaption(job)
  assert.ok(caption.includes(job.video.title), 'title in caption')
  assert.ok(caption.includes('https://youtu.be/dQw4w9WgXcQ'), 'URL in caption')
  assert.ok(caption.includes(job.jobId), 'jobId in caption')
  assert.ok(caption.length <= 1024, 'short caption under the cap')
  const longJob = buildMuseJob(
    { ...MUSE_SUMMARY_FULL, title: 'x'.repeat(3000) },
    { appVersion: '0.14.0', source: 'video-page', now: MUSE_NOW },
  )
  assert.equal(buildTelegramCaption(longJob).length, 1024, 'long caption truncated to exactly 1024')
})

function mockFetchFor({ worker, telegram }) {
  const calls = []
  const fetchFn = async (url, init) => {
    calls.push({ url, init })
    if (String(url).includes('/ring')) {
      if (worker instanceof Error) throw worker
      return worker
    }
    if (String(url).includes('api.telegram.org')) {
      if (telegram instanceof Error) throw telegram
      return telegram
    }
    throw new Error(`unexpected URL ${url}`)
  }
  return { fetchFn, calls }
}

const jsonResponse = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

test('museSend: sendMuseJob rings the bell first, then Telegram (mock fetch)', async () => {
  const job = buildMuseJob(MUSE_SUMMARY_FULL, { appVersion: '0.14.0', source: 'video-page', now: MUSE_NOW })
  const { fetchFn, calls } = mockFetchFor({
    worker: jsonResponse({ ok: true, jobId: job.jobId }),
    telegram: jsonResponse({ ok: true, result: { message_id: 1 } }),
  })
  const result = await sendMuseJob(job, MUSE_SETTINGS, fetchFn)
  assert.deepEqual(result, { ok: true, jobId: job.jobId, worker: 'sent', telegram: 'sent' })
  assert.equal(calls.length, 2, 'exactly two calls')
  // Worker leg.
  assert.ok(calls[0].url === 'https://hydra-bell.test.workers.dev/ring', 'worker URL is <url>/ring')
  assert.equal(calls[0].init.method, 'POST', 'worker POST')
  assert.equal(calls[0].init.headers['x-bell-key'], 'FAKE-BELL-KEY-FOR-TESTS', 'bell key header (test fake)')
  assert.deepEqual(JSON.parse(calls[0].init.body), job, 'worker body is the job JSON')
  // Telegram leg.
  assert.ok(
    calls[1].url === 'https://api.telegram.org/botFAKE-BOT-TOKEN-FOR-TESTS/sendDocument',
    'telegram URL carries the (fake) bot token',
  )
  const form = calls[1].init.body
  assert.equal(form.get('chat_id'), '123456789', 'chat_id field')
  const doc = form.get('document')
  assert.equal(doc.name, 'metadata-dQw4w9WgXcQ.json', 'document filename')
  assert.deepEqual(JSON.parse(await doc.text()), job, 'document content is the job JSON')
  const caption = form.get('caption')
  assert.ok(caption.length <= 1024, 'caption under the cap')
  assert.ok(caption.includes(job.jobId), 'caption carries the jobId')
})

test('museSend: sendMuseJob aborts before Telegram when the bell fails', async () => {
  const job = buildMuseJob(MUSE_SUMMARY_FULL, { appVersion: '0.14.0', source: 'video-page', now: MUSE_NOW })
  // Network error on the ring.
  const failing = mockFetchFor({ worker: new Error('boom'), telegram: jsonResponse({ ok: true }) })
  const r1 = await sendMuseJob(job, MUSE_SETTINGS, failing.fetchFn)
  assert.deepEqual(r1, {
    ok: false,
    jobId: job.jobId,
    worker: 'failed',
    telegram: 'skipped',
    error: 'Could not ring the Muse bell (Worker). Check the Worker URL and bell key in Settings — nothing was sent to Telegram.',
  })
  assert.equal(failing.calls.length, 1, 'Telegram never called after a network failure')
  // HTTP 401 on the ring.
  const denied = mockFetchFor({
    worker: jsonResponse({ ok: false, reason: 'unauthorized' }, 401),
    telegram: jsonResponse({ ok: true }),
  })
  const r2 = await sendMuseJob(job, MUSE_SETTINGS, denied.fetchFn)
  assert.equal(r2.worker, 'failed', 'worker failed on 401')
  assert.equal(r2.telegram, 'skipped', 'telegram skipped on 401')
  assert.equal(denied.calls.length, 1, 'Telegram never called after a 401')
})

test('museSend: Telegram failure after a successful ring is a partial success', async () => {
  const job = buildMuseJob(MUSE_SUMMARY_FULL, { appVersion: '0.14.0', source: 'video-page', now: MUSE_NOW })
  const { fetchFn, calls } = mockFetchFor({
    worker: jsonResponse({ ok: true, jobId: job.jobId }),
    telegram: jsonResponse({ ok: false, description: 'Bad Request: chat not found' }, 400),
  })
  const result = await sendMuseJob(job, MUSE_SETTINGS, fetchFn)
  assert.equal(result.ok, false, 'not a full success')
  assert.equal(result.worker, 'sent', 'bell still rang')
  assert.equal(result.telegram, 'failed', 'telegram failed')
  assert.ok(result.error.includes('Worker bell'), 'error says the job is still queued via the bell')
  assert.ok(!result.error.includes('FAKE-BOT-TOKEN-FOR-TESTS'), 'error never leaks the token')
  assert.equal(calls.length, 2, 'both legs were attempted')
})

/* ---------------- Worker bell (Phase 14) ---------------- */

function fakeKv() {
  const store = new Map()
  return {
    store,
    get: async (key) => (store.has(key) ? store.get(key) : null),
    put: async (key, value) => {
      store.set(key, value)
    },
  }
}

function bellRequest(method, path, { headers = {}, body = null } = {}) {
  return new Request(`https://hydra-bell.test.workers.dev${path}`, { method, headers, body })
}

const BELL_ENV = { BELL_KEY: 'FAKE-BELL-KEY-FOR-TESTS' }
const BELL_JOB = {
  jobId: 'muse-dQw4w9WgXcQ-20261130150405',
  app: 'bringas-metadata',
  appVersion: '0.14.0',
  createdAt: '2026-11-30T15:04:05.000Z',
  source: 'video-page',
  video: { videoId: 'dQw4w9WgXcQ', url: 'https://youtu.be/dQw4w9WgXcQ', title: 'Rick Astley', channelTitle: 'Rick Astley' },
}

test('bell: GET /latest on an empty store reports empty', async () => {
  const res = await handleBellRequest(bellRequest('GET', '/latest'), BELL_ENV, fakeKv())
  assert.equal(res.status, 200, 'status')
  assert.deepEqual(await res.json(), { ok: false, reason: 'empty' })
})

test('bell: POST /ring requires the bell key', async () => {
  const kv = fakeKv()
  const noKey = await handleBellRequest(
    bellRequest('POST', '/ring', { headers: { 'content-type': 'application/json' }, body: JSON.stringify(BELL_JOB) }),
    BELL_ENV,
    kv,
  )
  assert.equal(noKey.status, 401, 'missing key -> 401')
  assert.deepEqual(await noKey.json(), { ok: false, reason: 'unauthorized' })
  const wrongKey = await handleBellRequest(
    bellRequest('POST', '/ring', { headers: { 'content-type': 'application/json', 'x-bell-key': 'wrong' }, body: JSON.stringify(BELL_JOB) }),
    BELL_ENV,
    kv,
  )
  assert.equal(wrongKey.status, 401, 'wrong key -> 401')
  assert.equal(kv.store.size, 0, 'nothing stored on auth failure')
})

test('bell: POST /ring validates the job, then GET /latest and GET /job serve it', async () => {
  const kv = fakeKv()
  const headers = { 'content-type': 'application/json', 'x-bell-key': 'FAKE-BELL-KEY-FOR-TESTS' }
  const noJobId = await handleBellRequest(
    bellRequest('POST', '/ring', { headers, body: JSON.stringify({ app: 'bringas-metadata' }) }),
    BELL_ENV,
    kv,
  )
  assert.equal(noJobId.status, 400, 'missing jobId -> 400')
  assert.deepEqual(await noJobId.json(), { ok: false, reason: 'missing_jobId' })
  const badJson = await handleBellRequest(
    bellRequest('POST', '/ring', { headers, body: '{not json' }),
    BELL_ENV,
    kv,
  )
  assert.equal(badJson.status, 400, 'invalid JSON -> 400')
  const rung = await handleBellRequest(
    bellRequest('POST', '/ring', { headers, body: JSON.stringify(BELL_JOB) }),
    BELL_ENV,
    kv,
  )
  assert.equal(rung.status, 200, 'ring ok')
  assert.deepEqual(await rung.json(), { ok: true, jobId: BELL_JOB.jobId })
  const latest = await handleBellRequest(bellRequest('GET', '/latest'), BELL_ENV, kv)
  assert.deepEqual(await latest.json(), {
    jobId: BELL_JOB.jobId,
    videoId: 'dQw4w9WgXcQ',
    title: 'Rick Astley',
    channelTitle: 'Rick Astley',
    createdAt: '2026-11-30T15:04:05.000Z',
  })
  const fetched = await handleBellRequest(bellRequest('GET', `/job/${BELL_JOB.jobId}`), BELL_ENV, kv)
  assert.equal(fetched.status, 200, 'job fetch ok')
  assert.deepEqual(await fetched.json(), BELL_JOB, 'stored job round-trips')
  const missing = await handleBellRequest(bellRequest('GET', '/job/muse-nope-20261130000000'), BELL_ENV, kv)
  assert.equal(missing.status, 404, 'unknown job -> 404')
  assert.deepEqual(await missing.json(), { ok: false, reason: 'not_found' })
  const unknown = await handleBellRequest(bellRequest('GET', '/nope'), BELL_ENV, kv)
  assert.equal(unknown.status, 404, 'unknown route -> 404')
})

/* ---------------- Worker bell results (Phase 15) ---------------- */

const BELL_JOB_V15 = {
  ...BELL_JOB,
  jobId: 'muse-dQw4w9WgXcQ-20261130150406',
  appVersion: '0.15.0',
  resultToken: 'test-result-token-123',
}

async function ringV15Job(kv) {
  const res = await handleBellRequest(
    bellRequest('POST', '/ring', {
      headers: { 'content-type': 'application/json', 'x-bell-key': 'FAKE-BELL-KEY-FOR-TESTS' },
      body: JSON.stringify(BELL_JOB_V15),
    }),
    BELL_ENV,
    kv,
  )
  assert.equal(res.status, 200, 'v0.15 job rings ok')
}

test('bell: GET /result/:id reports not_found until Muse writes one', async () => {
  const kv = fakeKv()
  await ringV15Job(kv)
  const res = await handleBellRequest(bellRequest('GET', `/result/${BELL_JOB_V15.jobId}`), BELL_ENV, kv)
  assert.equal(res.status, 404, 'no result yet -> 404')
  assert.deepEqual(await res.json(), { ok: false, reason: 'not_found' })
})

test('bell: POST /result requires the per-job token', async () => {
  const kv = fakeKv()
  await ringV15Job(kv)
  const body = JSON.stringify({ jobId: BELL_JOB_V15.jobId, status: 'working' })
  const noToken = await handleBellRequest(
    bellRequest('POST', '/result', { headers: { 'content-type': 'application/json' }, body }),
    BELL_ENV,
    kv,
  )
  assert.equal(noToken.status, 401, 'missing token -> 401')
  const wrongToken = await handleBellRequest(
    bellRequest('POST', '/result', {
      headers: { 'content-type': 'application/json', 'x-result-token': 'wrong' },
      body,
    }),
    BELL_ENV,
    kv,
  )
  assert.equal(wrongToken.status, 401, 'wrong token -> 401')
  const missingJob = await handleBellRequest(
    bellRequest('POST', '/result', {
      headers: { 'content-type': 'application/json', 'x-result-token': 'whatever' },
      body: JSON.stringify({ jobId: 'muse-nope-20261130000000', status: 'working' }),
    }),
    BELL_ENV,
    kv,
  )
  assert.equal(missingJob.status, 404, 'unknown job -> 404')
  // A pre-0.15 job (no resultToken in the stored JSON) can never accept one.
  const kvOld = fakeKv()
  const rungOld = await handleBellRequest(
    bellRequest('POST', '/ring', {
      headers: { 'content-type': 'application/json', 'x-bell-key': 'FAKE-BELL-KEY-FOR-TESTS' },
      body: JSON.stringify(BELL_JOB),
    }),
    BELL_ENV,
    kvOld,
  )
  assert.equal(rungOld.status, 200, 'old job still rings')
  const oldJob = await handleBellRequest(
    bellRequest('POST', '/result', {
      headers: { 'content-type': 'application/json', 'x-result-token': 'anything' },
      body: JSON.stringify({ jobId: BELL_JOB.jobId, status: 'working' }),
    }),
    BELL_ENV,
    kvOld,
  )
  assert.equal(oldJob.status, 401, 'job without resultToken -> 401')
})

test('bell: POST /result validates status and blueprint, then GET /result serves it', async () => {
  const kv = fakeKv()
  await ringV15Job(kv)
  const headers = { 'content-type': 'application/json', 'x-result-token': 'test-result-token-123' }
  const badStatus = await handleBellRequest(
    bellRequest('POST', '/result', { headers, body: JSON.stringify({ jobId: BELL_JOB_V15.jobId, status: 'almost' }) }),
    BELL_ENV,
    kv,
  )
  assert.equal(badStatus.status, 400, 'unknown status -> 400')
  const noBlueprint = await handleBellRequest(
    bellRequest('POST', '/result', { headers, body: JSON.stringify({ jobId: BELL_JOB_V15.jobId, status: 'done' }) }),
    BELL_ENV,
    kv,
  )
  assert.equal(noBlueprint.status, 400, 'done without blueprint -> 400')
  const working = await handleBellRequest(
    bellRequest('POST', '/result', { headers, body: JSON.stringify({ jobId: BELL_JOB_V15.jobId, status: 'working' }) }),
    BELL_ENV,
    kv,
  )
  assert.equal(working.status, 200, 'working ok')
  assert.deepEqual(await working.json(), { ok: true, jobId: BELL_JOB_V15.jobId, status: 'working' })
  const workingRead = await handleBellRequest(bellRequest('GET', `/result/${BELL_JOB_V15.jobId}`), BELL_ENV, kv)
  const workingBody = await workingRead.json()
  assert.equal(workingBody.status, 'working', 'working status readable')
  assert.ok(typeof workingBody.updatedAt === 'string', 'updatedAt stamped')
  const done = await handleBellRequest(
    bellRequest('POST', '/result', {
      headers,
      body: JSON.stringify({ jobId: BELL_JOB_V15.jobId, status: 'done', blueprint: '# Blueprint v1' }),
    }),
    BELL_ENV,
    kv,
  )
  assert.equal(done.status, 200, 'done ok')
  const read = await handleBellRequest(bellRequest('GET', `/result/${BELL_JOB_V15.jobId}`), BELL_ENV, kv)
  const readBody = await read.json()
  assert.equal(readBody.status, 'done', 'done status readable')
  assert.equal(readBody.blueprint, '# Blueprint v1', 'blueprint stored')
  // A later write overwrites (revisions replace the previous blueprint).
  const done2 = await handleBellRequest(
    bellRequest('POST', '/result', {
      headers,
      body: JSON.stringify({ jobId: BELL_JOB_V15.jobId, status: 'done', blueprint: '# Blueprint v2' }),
    }),
    BELL_ENV,
    kv,
  )
  assert.equal(done2.status, 200, 'overwrite ok')
  const read2 = await handleBellRequest(bellRequest('GET', `/result/${BELL_JOB_V15.jobId}`), BELL_ENV, kv)
  assert.equal((await read2.json()).blueprint, '# Blueprint v2', 'latest write wins')
  const failed = await handleBellRequest(
    bellRequest('POST', '/result', {
      headers,
      body: JSON.stringify({ jobId: BELL_JOB_V15.jobId, status: 'failed', error: 'proxy timed out' }),
    }),
    BELL_ENV,
    kv,
  )
  assert.equal(failed.status, 200, 'failed ok')
  assert.equal((await handleBellRequest(bellRequest('GET', `/result/${BELL_JOB_V15.jobId}`), BELL_ENV, kv)).status, 200)
  const failedBody = await (await handleBellRequest(bellRequest('GET', `/result/${BELL_JOB_V15.jobId}`), BELL_ENV, kv)).json()
  assert.equal(failedBody.status, 'failed', 'failed readable')
  assert.equal(failedBody.error, 'proxy timed out', 'error stored')
})

test('bell: POST /result rejects an oversized blueprint', async () => {
  const kv = fakeKv()
  await ringV15Job(kv)
  const res = await handleBellRequest(
    bellRequest('POST', '/result', {
      headers: { 'content-type': 'application/json', 'x-result-token': 'test-result-token-123' },
      body: JSON.stringify({ jobId: BELL_JOB_V15.jobId, status: 'done', blueprint: 'x'.repeat(100001) }),
    }),
    BELL_ENV,
    kv,
  )
  assert.equal(res.status, 400, 'blueprint over 100k chars -> 400')
})

/* ---------------- "Kirim ke Muse" results (Phase 15) ---------------- */

test('museSend: buildMuseJob carries a per-job resultToken', () => {
  const job = buildMuseJob(MUSE_SUMMARY_FULL, { appVersion: '0.15.0', source: 'video-page', now: MUSE_NOW })
  assert.match(
    job.resultToken,
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    'generated token is a UUID',
  )
  const fixed = buildMuseJob(MUSE_SUMMARY_FULL, {
    appVersion: '0.15.0',
    source: 'video-page',
    now: MUSE_NOW,
    resultToken: 'fixed-token-for-tests',
  })
  assert.equal(fixed.resultToken, 'fixed-token-for-tests', 'caller-provided token is used as-is')
  assert.equal(fixed.jobId, job.jobId, 'same inputs give the same jobId')
})

test('museSend: buildMuseRevisionJob points at its parent with a minimal video block', () => {
  const parent = {
    jobId: 'muse-dQw4w9WgXcQ-20261130150405',
    videoId: 'dQw4w9WgXcQ',
    title: 'Rick Astley',
    channelTitle: 'Rick Astley',
  }
  const rev = buildMuseRevisionJob(parent, 'ganti nama channelnya', {
    appVersion: '0.15.0',
    now: MUSE_NOW,
    resultToken: 'rev-token',
  })
  assert.equal(rev.kind, 'revision', 'kind revision')
  assert.equal(rev.parentJobId, parent.jobId, 'parentJobId')
  assert.equal(rev.revisionNote, 'ganti nama channelnya', 'revisionNote')
  assert.equal(rev.source, 'muse-results', 'source is the results page')
  assert.equal(rev.resultToken, 'rev-token', 'own resultToken')
  assert.equal(rev.video.videoId, 'dQw4w9WgXcQ', 'videoId')
  assert.equal(rev.video.url, 'https://youtu.be/dQw4w9WgXcQ', 'url')
  assert.ok(!('tags' in rev.video), 'revision video block carries no full payload')
  assert.ok(!('description' in rev.video), 'no description in the revision block')
})

test('museSend: fetchMuseResult maps bell answers to result / null / throw', async () => {
  const done = { jobId: 'muse-x-1', status: 'done', blueprint: '# B', updatedAt: '2026-12-02T00:00:00.000Z' }
  const fetchOk = async () => jsonResponse(done)
  assert.deepEqual(await fetchMuseResult('https://hydra-bell.test.workers.dev', 'muse-x-1', fetchOk), done, '200 returns the result')
  const fetch404 = async () => jsonResponse({ ok: false, reason: 'not_found' }, 404)
  assert.equal(await fetchMuseResult('https://hydra-bell.test.workers.dev', 'muse-x-1', fetch404), null, '404 means no result yet')
  const fetchWrong = async () => jsonResponse({ ...done, jobId: 'muse-x-2' })
  assert.equal(await fetchMuseResult('https://hydra-bell.test.workers.dev', 'muse-x-1', fetchWrong), null, 'mismatched jobId is ignored')
  const fetch500 = async () => jsonResponse({ ok: false }, 500)
  await assert.rejects(
    fetchMuseResult('https://hydra-bell.test.workers.dev', 'muse-x-1', fetch500),
    /HTTP 500/,
    'non-404 errors throw so the poller retries',
  )
})

/* ---------------- Blueprint Markdown (Phase 15) ---------------- */

test('renderMarkdown renders headings, bold, lists, code and links — and escapes HTML', () => {
  const html = renderMarkdown(
    [
      '# Channel Name',
      '',
      '## Title formula',
      '',
      'A **bold** claim and `inline code` plus https://youtu.be/dQw4w9WgXcQ',
      '',
      '- one',
      '- two',
      '',
      '1. first',
      '2. second',
      '',
      '---',
      '',
      '<script>alert(1)</script>',
    ].join('\n'),
  )
  assert.ok(html.includes('<h1>Channel Name</h1>'), 'h1')
  assert.ok(html.includes('<h2>Title formula</h2>'), 'h2')
  assert.ok(html.includes('<strong>bold</strong>'), 'bold')
  assert.ok(html.includes('<code>inline code</code>'), 'code span')
  assert.ok(!html.includes('**bold**'), 'no raw bold markers left')
  assert.ok(html.includes('<a href="https://youtu.be/dQw4w9WgXcQ"'), 'bare URL linked')
  assert.ok(html.includes('<ul><li>one</li><li>two</li></ul>'), 'bullet list')
  assert.ok(html.includes('<ol><li>first</li><li>second</li></ol>'), 'numbered list')
  assert.ok(html.includes('<hr>'), 'rule')
  assert.ok(!html.includes('<script>'), 'injected script tag is escaped, not rendered')
  assert.ok(html.includes('&lt;script&gt;'), 'escaped script text survives as text')
  // Bold markers inside a code span stay literal.
  assert.ok(renderMarkdown('`a **b** c`').includes('<code>a **b** c</code>'), 'no bold inside code')
})

/* ---------------- Phase 16: blueprint cleanup, sections, continuations, cancel ---------------- */

const BLUEPRINT_FIXTURE = [
  '# Blueprint Channel — Drift Phonk / Night Drive (dari TOKYO NIGHT DRIVE)',
  '',
  '## 1. Sumber',
  '- **Video:** "TOKYO NIGHT DRIVE" — dari `video.title`',
  '- **Channel sumber:** TOKYO NIGHT DRIFT — dari `video.channelTitle` (channelId `UCj4nX6VNGIpHEeVuqvomfPw`)',
  '- **Kategori:** Music — dari `video.categoryId 10` + `video.category "Music"`. Pakai Music, bukan People & Blogs.',
  '- **Publish:** Rabu, 2 Desember 2026, 13:42 WIB — dari `video.publishedAt` (2026-12-02T06:42:23Z)',
  '- **Durasi:** 6:22 (382 detik) — dari `video.duration` / `video.durationSeconds`',
  '- **Thumbnail:** tersedia sampai maxres 1280×720 — dari `thumbnails[0]` (1280×720).',
  '',
  '## 2. Nama channel (3 opsi)',
  '1. **NEON DRIFT CLUB** ⭐ (rekomendasi) — paling gampang diingat, langsung kebaca niche-nya.',
  '2. **MIDNIGHT PHONK GARAGE** — nuansa bengkel malam, cocok buat phonk.',
  '3. **ASPHALT PHONK** — pendek, keras, gampang dicari.',
  '',
  '## 3. Setting YT Studio',
  '**Deskripsi channel:**',
  '> Night drives, neon streets, and bass that shakes the asphalt.',
  '>',
  '> New mixes every week.',
  '',
  '**Formula judul default:** `[TEMA] [TAHUN] [EMOJI] [GAYA] | [SETTING] & [VIBE]` — mengikuti struktur `video.title` sumber.',
  '',
  '## 4. Formula judul (dari struktur judul sumber)',
  '1. **[GENRE] [TAHUN] [EMOJI] [GAYA] | [SETTING] & [VIBE]** — contoh: `DRIFT PHONK 2026`',
  '',
  '## 5. Tag / keyword',
  '- **Tag sumber:** tidak ada — `video.tags` kosong.',
  '- **Keyword inti niche (dari kata-kata di judul sumber):** drift phonk, japanese drift phonk, night drive, neon vibes, extreme bass',
].join('\n')

test('blueprint: cleanBlueprintText strips every "— dari video.xxx" fragment', () => {
  const cleaned = cleanBlueprintText(BLUEPRINT_FIXTURE)
  assert.ok(!cleaned.includes('dari `video.'), 'no backticked video.* citation survives')
  assert.ok(!cleaned.includes('video.title'), 'video.title gone')
  assert.ok(!cleaned.includes('video.categoryId'), 'categoryId gone')
  assert.ok(!cleaned.includes('video.publishedAt'), 'publishedAt gone')
  assert.ok(!cleaned.includes('video.duration'), 'duration gone')
  assert.ok(!cleaned.includes('thumbnails[0]'), 'thumbnails ref gone')
  assert.ok(!cleaned.includes('mengikuti struktur'), 'structure variant gone')
  assert.ok(!cleaned.includes('channelId `UCj4'), 'channelId paren gone')
  // Facts survive, punctuation intact.
  assert.ok(cleaned.includes('"TOKYO NIGHT DRIVE"'), 'title survives')
  assert.ok(cleaned.includes('**Kategori:** Music. Pakai Music, bukan People & Blogs.'), 'category sentence intact')
  assert.ok(cleaned.includes('13:42 WIB'), 'publish time survives')
  assert.ok(cleaned.includes('6:22 (382 detik)'), 'duration survives')
  assert.ok(cleaned.includes('tersedia sampai maxres 1280×720.'), 'thumbnail line intact')
  // Legit prose that merely mentions "dari" without a field ref survives.
  assert.ok(cleaned.includes('Keyword inti niche (dari kata-kata di judul sumber)'), 'legit "dari" prose kept')
  assert.ok(cleaned.includes('NEON DRIFT CLUB'), 'names survive')
})

test('blueprint: splitBlueprintSections splits on ## headings, keeps the prelude', () => {
  const sections = splitBlueprintSections(cleanBlueprintText(BLUEPRINT_FIXTURE))
  assert.equal(sections.length, 6, 'prelude + 5 numbered sections')
  assert.equal(sections[0].title, '', 'prelude has no title')
  assert.ok(sections[0].body.startsWith('# Blueprint Channel'), 'prelude is the h1 line')
  assert.equal(sections[1].title, '1. Sumber', 'first section title')
  assert.equal(sections[2].title, '2. Nama channel (3 opsi)', 'names section title')
  assert.ok(!sections[1].body.includes('##'), 'heading lines are stripped from bodies')
})

test('blueprint: extractSectionCopy pulls names, description, titles, tags', () => {
  const sections = splitBlueprintSections(cleanBlueprintText(BLUEPRINT_FIXTURE))
  const byTitle = (frag) => sections.find((s) => s.title.includes(frag))
  const names = extractSectionCopy(byTitle('Nama channel').title, byTitle('Nama channel').body)
  assert.equal(names.label, 'Salin nama', 'names label')
  assert.equal(names.text, 'NEON DRIFT CLUB\nMIDNIGHT PHONK GARAGE\nASPHALT PHONK', 'names only, one per line')
  const desc = extractSectionCopy(byTitle('Setting').title, byTitle('Setting').body)
  assert.equal(desc.label, 'Salin deskripsi', 'description label')
  assert.equal(
    desc.text,
    'Night drives, neon streets, and bass that shakes the asphalt.\n\nNew mixes every week.',
    'first blockquote, de-quoted',
  )
  const titles = extractSectionCopy(byTitle('Formula judul').title, byTitle('Formula judul').body)
  assert.equal(titles.label, 'Salin formula judul', 'titles label')
  assert.ok(titles.text.includes('DRIFT PHONK 2026'), 'formula + example copied whole')
  const tags = extractSectionCopy(byTitle('Tag').title, byTitle('Tag').body)
  assert.equal(tags.label, 'Salin tag', 'tags label')
  assert.equal(
    tags.text,
    'drift phonk, japanese drift phonk, night drive, neon vibes, extreme bass',
    'keyword bullet list extracted',
  )
  assert.equal(extractSectionCopy('1. Sumber', byTitle('Sumber').body), null, 'source section has no copy button')
})

test('blueprint: extractChannelNameOptions pulls the 3 names for the lock checklist', () => {
  const sections = splitBlueprintSections(cleanBlueprintText(BLUEPRINT_FIXTURE))
  const byTitle = (frag) => sections.find((s) => s.title.includes(frag))
  assert.deepEqual(
    extractChannelNameOptions(cleanBlueprintText(BLUEPRINT_FIXTURE)),
    ['NEON DRIFT CLUB', 'MIDNIGHT PHONK GARAGE', 'ASPHALT PHONK'],
    'TOKYO blueprint names, in order',
  )
  assert.deepEqual(
    extractChannelNameOptions(
      '## 2. Nama channel (3 opsi)\n\n1. **BASSLINE MIDNIGHT** ⭐ (rekomendasi) — bass + night drive.\n2. **SUBWOOFER DRIVE** — car audio.\n3. **NIGHT PULSE BASS** — malam + energi.',
    ),
    ['BASSLINE MIDNIGHT', 'SUBWOOFER DRIVE', 'NIGHT PULSE BASS'],
    'BASSLINE names, star marker ignored',
  )
  assert.deepEqual(
    extractChannelNameOptions('## 1. Sumber\n\n- Video: x\n'),
    [],
    'no name section → empty, UI falls back to free text',
  )
  assert.deepEqual(extractChannelNameOptions(''), [], 'empty input → empty')
})

test('blueprint: extractThumbnailBrief pulls the Thumbnail section, null when absent', () => {
  const recipe = [
    '## Judul (3 opsi)',
    '',
    '1. **A** — x',
    '',
    '## Thumbnail',
    '',
    'Black sports car on a rainy neon highway, cyan + magenta, low angle.',
    'Bedanya dari sumber: mobil hitam, bukan putih; hujan, bukan kering.',
    'Bedanya dari video ke-1: jalan tol, bukan garasi.',
  ].join('\n')
  assert.equal(
    extractThumbnailBrief(recipe),
    'Black sports car on a rainy neon highway, cyan + magenta, low angle.\nBedanya dari sumber: mobil hitam, bukan putih; hujan, bukan kering.\nBedanya dari video ke-1: jalan tol, bukan garasi.',
    'brief is the whole Thumbnail body',
  )
  assert.equal(
    extractThumbnailBrief('## Judul (3 opsi)\n\n1. **A** — x\n'),
    null,
    'no Thumbnail section → null, never guessed',
  )
  assert.equal(extractThumbnailBrief(''), null, 'empty input → null')
})

test('renderMarkdown renders a blockquote as a quote box, never a literal ">"', () => {
  const html = renderMarkdown('> Night drives, neon streets.\n>\n> New mixes every week.')
  assert.ok(html.includes('<blockquote>'), 'blockquote tag')
  assert.ok(html.includes('Night drives, neon streets.<br><br>New mixes every week.'), 'lines joined, blank line kept')
  assert.ok(!html.includes('&gt;'), 'no literal > leaks into the output')
  // A > inside normal prose still escapes.
  assert.ok(renderMarkdown('a > b').includes('a &gt; b'), 'prose > still escaped')
  // Bold inside a quote still works.
  assert.ok(renderMarkdown('> **Bold** night').includes('<strong>Bold</strong>'), 'bold inside quote')
})

test('museSend: buildMuseContinuationJob points at its locked parent with a note', () => {
  const parent = {
    jobId: 'muse-JYC12XHujyc-20261202082235',
    videoId: 'JYC12XHujyc',
    title: 'TOKYO NIGHT DRIVE',
    channelTitle: 'TOKYO NIGHT DRIFT',
  }
  const cont = buildMuseContinuationJob(parent, 'buatin judul + deskripsi + tag buat video ke-2', {
    appVersion: '0.16.0',
    now: MUSE_NOW,
    resultToken: 'cont-token',
  })
  assert.equal(cont.kind, 'continuation', 'kind continuation')
  assert.equal(cont.parentJobId, parent.jobId, 'parentJobId')
  assert.equal(cont.continuationNote, 'buatin judul + deskripsi + tag buat video ke-2', 'continuationNote')
  assert.equal(cont.source, 'muse-results', 'source is the results page')
  assert.equal(cont.resultToken, 'cont-token', 'own resultToken')
  assert.equal(cont.video.videoId, 'JYC12XHujyc', 'videoId')
  assert.ok(!('tags' in cont.video), 'continuation video block carries no full payload')
  assert.ok(!('revisionNote' in cont), 'continuation carries no revisionNote')
})

test('museSend: buildMuseContinuationJob carries lockedName + previous thumbnails (Phase 17)', () => {
  const parent = {
    jobId: 'muse-ntfZ-_VuyA0-20261202114049',
    videoId: 'ntfZ-_VuyA0',
    title: 'BASS BOOSTED EDM 2026',
    channelTitle: 'BASS DRIVE',
  }
  const recipe = buildMuseContinuationJob(parent, 'genre trap', {
    appVersion: '0.17.0',
    now: MUSE_NOW,
    resultToken: 'recipe-token',
    lockedName: 'BASSLINE MIDNIGHT',
    previousThumbnails: [
      { videoNo: 1, brief: 'White sports car in a garage, red neon, front angle.' },
    ],
  })
  assert.equal(recipe.kind, 'continuation', 'kind continuation')
  assert.equal(recipe.lockedName, 'BASSLINE MIDNIGHT', 'locked name travels in the job')
  assert.deepEqual(
    recipe.previousThumbnails,
    [{ videoNo: 1, brief: 'White sports car in a garage, red neon, front angle.' }],
    'earlier thumbnail briefs travel in the job',
  )
  assert.equal(recipe.continuationNote, 'genre trap', 'theme note kept')
  // A standard recipe (empty note, no earlier thumbnails) omits the
  // optional fields entirely — same omit-empty contract as buildMuseJob.
  const standard = buildMuseContinuationJob(parent, '   ', {
    appVersion: '0.17.0',
    now: MUSE_NOW,
    resultToken: 'recipe-token-2',
  })
  assert.ok(!('continuationNote' in standard), 'empty note omitted')
  assert.ok(!('lockedName' in standard), 'no locked name → omitted')
  assert.ok(!('previousThumbnails' in standard), 'no earlier thumbnails → omitted')
  assert.ok('previousThumbnails' in recipe, 'non-empty list kept')
})

test('downloader: isCancelledClose — the flag decides, signals are the fallback', () => {
  assert.equal(isCancelledClose(true, null), true, 'Windows case: flag set, signal null')
  assert.equal(isCancelledClose(true, 'SIGKILL'), true, 'flag set + signal')
  assert.equal(isCancelledClose(false, 'SIGTERM'), true, 'POSIX SIGTERM')
  assert.equal(isCancelledClose(false, 'SIGKILL'), true, 'POSIX SIGKILL')
  assert.equal(isCancelledClose(false, null), false, 'plain exit is not a cancel')
  assert.equal(isCancelledClose(false, 'SIGINT'), false, 'other signals are not cancels')
})

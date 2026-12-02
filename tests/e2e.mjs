// End-to-end UI tests: drive the real app through CDP and assert what the
// user actually sees (error states, cooldown messages, cancel, history
// reopen, export, explorer pages). Run: npm run test:e2e
// Expects the production build to exist (`npm run build` first).
// Launch the app first, e.g.:
//   MW_ALLOW_DEVTOOLS=1 npx electron . --no-sandbox --remote-debugging-port=9222
// (Phase 16 locks DevTools in production builds; MW_ALLOW_DEVTOOLS=1 opts
// the test launch back in so CDP can attach. Without it, verify the
// /json endpoint answers before assuming the app is up.)
import { writeFileSync } from 'node:fs'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const results = []
function check(name, ok, detail = '') {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}

const list = await (await fetch('http://127.0.0.1:9222/json')).json()
const page = list.find((t) => t.type === 'page')
const ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((resolve) => { ws.onopen = resolve })
let id = 0
const pending = new Map()
const consoleErrors = []
ws.onmessage = (e) => {
  const m = JSON.parse(e.data)
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id) }
  if (m.method === 'Runtime.exceptionThrown') {
    consoleErrors.push(m.params.exceptionDetails?.text ?? 'exception')
  }
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
    consoleErrors.push(m.params.args.map((a) => a.value ?? a.description ?? '').join(' '))
  }
}
const send = (method, params = {}) => new Promise((resolve) => { const i = ++id; pending.set(i, resolve); ws.send(JSON.stringify({ id: i, method, params })) })
await send('Runtime.enable')
await send('Page.enable')
const evalJs = async (expression) => {
  const ev = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (ev.result?.exceptionDetails) return 'EVAL ERR: ' + JSON.stringify(ev.result.exceptionDetails).slice(0, 300)
  return ev.result?.result?.value
}
const bodyText = async () => evalJs('document.body.innerText')
const has = async (text) => (await bodyText()).includes(text)
const shot = async (path) => {
  const s = await send('Page.captureScreenshot', { format: 'png' })
  if (s.result?.data) writeFileSync(path, Buffer.from(s.result.data, 'base64'))
}
const clickBtn = async (label, exact = false) => evalJs(`(() => { const b=[...document.querySelectorAll('button')].filter(x=>x.offsetParent!==null).find(x=>${exact ? `x.textContent.trim()===${JSON.stringify(label)}` : `x.textContent.trim().startsWith(${JSON.stringify(label)})`}); if(!b) return 'NOT FOUND'; b.click(); return 'ok' })()`)
// Phase 15: with keep-alive every work page stays mounted (hidden), so
// selectors must pick the VISIBLE field — the first match in document
// order may belong to a hidden page.
const setField = async (selector, value) => evalJs(`(() => { const el=[...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>e.offsetParent!==null); if(!el) return 'no field'; const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype; const setter=Object.getOwnPropertyDescriptor(proto,'value').set; setter.call(el,${JSON.stringify(value)}); el.dispatchEvent(new Event('input',{bubbles:true})); return 'set' })()`)
const waitFor = async (text, timeoutMs = 30000) => {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    if (await has(text)) return true
    await sleep(500)
  }
  return false
}

check('bridge present', (await evalJs('typeof window.mw')) === 'object')

/* ---------- Video page: invalid, cooldown, valid ---------- */
console.log('nav video:', await clickBtn('Video Scraper'))
await sleep(600)
await setField('input[placeholder*="youtu.be"]', 'aaaaaaaaaaa')
await clickBtn('Fetch Metadata')
check('invalid video shows the not-found message', await waitFor('nothing came back'), 'expected "nothing came back"')
check('invalid video does not show a video title', !(await has('Never Gonna Give You Up')))

await setField('input[placeholder*="youtu.be"]', 'https://youtu.be/dQw4w9WgXcQ')
await clickBtn('Fetch Metadata')
check('immediate re-run shows the cooldown message', await waitFor('Please wait'), 'expected "Please wait"')
await sleep(3500)
await clickBtn('Fetch Metadata')
check('valid video shows its title', await waitFor('Never Gonna Give You Up'))
check('valid video shows the views stat', await has('Views'))
check('upload time shows in WIB, not UTC', await has('25 Oct 2009, 13:57 WIB'))

/* ---------- Localizations + copy (Phase 7) ---------- */
await sleep(3500)
await setField('input[placeholder*="youtu.be"]', 'https://youtu.be/JGwWNGJdvx8')
await clickBtn('Fetch Metadata')
check('shape of you shows its title', await waitFor('Shape of You'))
check('translations section lists 6 languages', await waitFor('Translations (6)'))
check('translations show a translated title (Filipino)', await has('Hugis ng Katawan Mo'))
check('translations section has a copy-all button', await has('Copy all'))
// Headless Electron may deny the real clipboard, so stub it: the component
// logic (click -> "Copied" state) is what this check proves.
await evalJs(`Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => {} }, configurable: true })`)
console.log('copy title:', await clickBtn('Copy title'))
check('copy button flips to Copied', await waitFor('Copied', 5000))
await shot('/tmp/mw-p5-video.png')

/* ---------- Export from the Video page ---------- */
console.log('export:', await clickBtn('Export JSON / CSV / ZIP'))
check('export reports a saved folder', await waitFor('Saved to', 15000))

/* ---------- Kirim ke Muse (Phase 14): button present, disabled without settings ---------- */
check(
  'muse send button is disabled without settings',
  (await evalJs(`(() => { const b=[...document.querySelectorAll('button')].find(x=>x.textContent.includes('Kirim ke Muse')); return b ? b.disabled : 'missing' })()`)) === true,
)
check('muse send shows the settings hint', await has('Lengkapi pengaturan Telegram'))

/* ---------- Bulk page: small job, then cancel a big one ---------- */
console.log('nav bulk:', await clickBtn('Bulk Scraper'))
await sleep(600)
console.log('bulk textarea:', await setField('textarea', 'https://youtu.be/dQw4w9WgXcQ\nhttps://youtu.be/9bZkp7q19f0\nhttps://youtu.be/dQw4w9WgXcQ\naaaaaaaaaaa'))
await clickBtn('Start bulk job')
// The 2-video job finishes in ~1 s, too fast to reliably catch the progress
// bar mid-flight — its completion is the progress proof (checked below).
check('bulk finishes with 2 videos', await waitFor('2 video(s)', 60000))
check('bulk lists 1 unavailable', await has('1 unavailable'))
check('bulk shows the retry-failed button', await has('Retry 1 failed'))
await sleep(15500)

console.log('bulk cancel textarea:', await setField('textarea', 'https://www.youtube.com/channel/UCuAXFkgsw1L7xaCfnd5JJOw'))
await clickBtn('Start bulk job')
check('bulk shows live progress on a long job', await waitFor('Working:', 10000))
await sleep(2500)
console.log('bulk cancel:', await clickBtn('Cancel job'))
check('bulk cancel shows partial results', await waitFor('Cancelled — partial results', 30000))
await sleep(15500)

/* ---------- Search page ---------- */
console.log('nav search:', await clickBtn('Search Explorer'))
await sleep(600)
await setField('input[placeholder*="Search keywords"]', 'lofi hip hop radio')
await clickBtn('Search', true)
check('search returns results', await waitFor('50 video(s) fetched', 60000))
check(
  'search rows have a Get metadata button',
  (await evalJs(`[...document.querySelectorAll('button')].filter(b=>b.textContent.includes('Get metadata')).length`)) >= 1,
)
check(
  'search rows have a Kirim ke Muse button',
  (await evalJs(`[...document.querySelectorAll('button')].filter(b=>b.textContent.includes('Kirim ke Muse')).length`)) >= 1,
)
console.log('get metadata:', await evalJs(`(() => { const b=[...document.querySelectorAll('button')].find(x=>x.textContent.includes('Get metadata')); if(!b) return 'NOT FOUND'; b.click(); return 'ok' })()`))
check('get metadata opens the Video page', await waitFor('Video Scraper', 15000))
check(
  'get metadata prefills the video URL',
  (await evalJs(`(document.querySelector('input[placeholder*="youtu.be"]') || {}).value || ''`)).includes('youtu.be/'),
)
await shot('/tmp/mw-p5-search.png')

/* ---------- History page: entries + reopen ---------- */
console.log('nav history:', await clickBtn('History'))
// The Get-metadata lookup above just ran a normal lookup; the 3 s submit
// cooldown must expire before the reopen lookup, or main rejects it.
await sleep(4000)
check('history lists the video lookup', await has('Never Gonna Give You Up'))
console.log('history reopen:', await evalJs(`(() => { const b=[...document.querySelectorAll('button')].find(x=>x.textContent.includes('Never Gonna Give You Up')); if(!b) return 'NOT FOUND'; b.click(); return 'ok' })()`))
check('history reopen runs the lookup on the Video page', await waitFor('Never Gonna Give You Up', 15000))
await sleep(3500)

/* ---------- DNA snapshot (Stage 7a) ---------- */
console.log('nav channel:', await clickBtn('Channel Scraper'))
await sleep(600)
await setField('input[placeholder*="@Google"]', 'https://www.youtube.com/@Google')
await sleep(3500)
await clickBtn('Fetch Metadata')
check('channel page shows its title', await waitFor('Google'))
check('channel page shows the DNA snapshot card', await has('DNA snapshot'))
console.log('dna limit:', await evalJs(`(() => { const el=document.querySelector('#dna-limit'); if(!el) return 'no select'; el.value='100'; el.dispatchEvent(new Event('change',{bubbles:true})); return 'set' })()`))
console.log('take snapshot:', await clickBtn('Take snapshot'))
const snapshotSaved = await waitFor('Snapshot saved', 120000)
check(
  'snapshot saves',
  snapshotSaved,
  snapshotSaved ? '' : (await has('Snapshot failed')) ? 'UI reported a snapshot failure' : 'no result message after 120s',
)
check('snapshot recorded in the store', (await evalJs(`window.mw.dnaListSnapshots('UCK8sQmJBp8GCxrOtXWBpyEA').then(l=>l.length)`)) >= 1)

/* ---------- DNA compare (Stage 7b) ---------- */
console.log('dna limit 250:', await evalJs(`(() => { const el=document.querySelector('#dna-limit'); if(!el) return 'no select'; el.value='250'; el.dispatchEvent(new Event('change',{bubbles:true})); return 'set' })()`))
console.log('take second snapshot:', await clickBtn('Take snapshot'))
const secondSaved = await waitFor('Snapshot saved', 120000)
check('second snapshot saves', secondSaved, secondSaved ? '' : 'no result message after 120s')
const compareSections = await evalJs(`(async () => { const list = await window.mw.dnaListSnapshots('UCK8sQmJBp8GCxrOtXWBpyEA'); if (list.length < 2) return 'only ' + list.length + ' snapshots'; const r = await window.mw.dnaCompare(list[0].id, list[1].id); return r.report ? r.report.sections.length : ('ERR:' + (r.error?.message ?? '')) })()`)
check('compare returns a 12-section report', compareSections === 12, `got ${JSON.stringify(compareSections)}`)

/* ---------- DNA tracker page (Stage 7c) ---------- */
console.log('nav dna:', await clickBtn('DNA Evolution Tracker'))
await sleep(600)
check('tracker shows the channel picker', await has('Load channel'))
await setField('input[placeholder*="Channel URL"]', 'https://www.youtube.com/@Google')
await clickBtn('Load channel')
check('tracker loads the channel', await waitFor('Tracking', 15000))
check('tracker timeline lists snapshots', await has('video(s) analyzed'))
console.log('select one snapshot:', await evalJs(`(() => { const boxes=[...document.querySelectorAll('input[type="checkbox"]')].filter(b=>b.offsetParent!==null); if (boxes.length < 1) return 'no boxes'; boxes[0].click(); return 'ok' })()`))
check(
  'compare stays disabled with only 1 snapshot selected',
  (await evalJs(`(() => { const b=[...document.querySelectorAll('button')].find(x=>x.textContent.includes('Select 2 snapshots')); return b ? b.disabled : 'no button' })()`)) === true,
)
console.log('take snapshot from tracker:', await clickBtn('Take snapshot'))
check('tracker snapshot saves', await waitFor('Snapshot saved', 120000))
console.log('select two snapshots:', await evalJs(`(() => { const boxes=[...document.querySelectorAll('input[type="checkbox"]')].filter(b=>b.offsetParent!==null); if (boxes.length < 3) return 'only ' + boxes.length + ' boxes'; boxes.filter(b=>b.checked).forEach(b=>b.click()); boxes[0].click(); boxes[2].click(); return 'ok' })()`))
console.log('compare from tracker:', await clickBtn('Compare selected'))
check('tracker compare renders the report', await waitFor('Evolution report', 30000))
check('report shows the executive summary', await has('Executive Summary'))
check('report findings carry class badges', await has('OBSERVED'))
check('dashboard shows the thumbnail contact sheet', await has('Thumbnail contact sheet'))
check(
  'contact sheet has thumbnail images',
  (await evalJs(`document.querySelectorAll('img[src*="ytimg"]').length`)) >= 1,
)
console.log('generate blueprint:', await clickBtn('Generate Blueprint'))
check('blueprint wizard renders steps', await waitFor('steps done', 15000))
check('blueprint offers the .md download', await has('Download .md'))
console.log('check a blueprint step:', await evalJs(`(() => { const c=[...document.querySelectorAll('input[type="checkbox"]')].filter(x=>x.offsetParent!==null).find(x=>(x.getAttribute('aria-label')||'').startsWith('Mark step done')); if(!c) return 'NOT FOUND'; c.click(); return 'ok' })()`))
check(
  'blueprint progress counts the checked step',
  (await evalJs(`(() => { const el=[...document.querySelectorAll('*')].find(x=>x.children.length===0 && x.textContent.includes('steps done')); return el ? el.textContent : 'NOT FOUND' })()`)).startsWith('1 / '),
)

/* ---------- Thumbnail Explorer: 12 variants ---------- */
console.log('nav thumbnails:', await clickBtn('Thumbnail Explorer'))
await sleep(600)
await setField('input[placeholder*="youtu.be"]', 'https://youtu.be/dQw4w9WgXcQ')
await clickBtn('List Thumbnails')
check('thumbnail explorer lists 12 variants', await waitFor('12 variants', 20000))
check('thumbnail explorer shows download buttons', (await evalJs(`[...document.querySelectorAll('button')].filter(b=>b.textContent.trim().startsWith('Download')).length`)) >= 12)

/* ---------- Archive Explorer: captures ---------- */
console.log('nav archive:', await clickBtn('Archive Explorer'))
await sleep(600)
await setField('input[placeholder*="youtu.be"]', 'https://youtu.be/dQw4w9WgXcQ')
await clickBtn('Search Archive')
check('archive lists watch-page captures', await waitFor('Watch page captures', 30000))
check('archive lists thumbnail captures', await has('Thumbnail captures'))

/* ---------- API Explorer: raw call ---------- */
console.log('nav api:', await clickBtn('API Explorer'))
await sleep(600)
await clickBtn('Run request')
check('api explorer returns raw JSON with the video id', await waitFor('dQw4w9WgXcQ', 20000))
check('api explorer shows the quota cost', await has('quota unit'))

/* ---------- Settings: theme toggle persists ---------- */
console.log('nav settings:', await clickBtn('Settings'))
await sleep(600)
check('settings shows the Kirim ke Muse section', await has('Kirim ke Muse'))
check(
  'settings has password fields for the bot token and bell key',
  (await evalJs(`[...document.querySelectorAll('input[type="password"]')].length`)) >= 2,
)
await evalJs(`document.documentElement.classList.contains('dark')`)
const before = await evalJs(`document.documentElement.classList.contains('dark') ? 'dark' : 'light'`)
console.log('theme toggle:', await evalJs(`(() => { const b=[...document.querySelectorAll('button')].find(x=>(x.getAttribute('title')||'').startsWith('Switch to')); if(!b) return 'NOT FOUND'; b.click(); return 'ok' })()`))
await sleep(800)
const after = await evalJs(`document.documentElement.classList.contains('dark') ? 'dark' : 'light'`)
check('theme toggle flips dark/light', before !== after, `${before} -> ${after}`)
check('theme persists in settings', (await evalJs(`window.mw.getSettings().then(s=>s.theme)`)) === after)
// Restore the original theme so the app is left as found.
if (before !== after) {
  await evalJs(`(() => { const b=[...document.querySelectorAll('button')].find(x=>(x.getAttribute('title')||'').startsWith('Switch to')); b && b.click(); return 'ok' })()`)
  await sleep(500)
}

/* ---------- Downloader (Phase 12) ---------- */
console.log('nav downloader:', await clickBtn('Downloader'))
await sleep(600)
check('downloader page renders', await has('Video URL or ID'))
// Phase 16 two-column layout: on a fresh page (no download started yet)
// the right column shows its empty state. Checked HERE, before the
// download below runs — after a failed download the page legitimately
// shows that download's error/result instead.
check('downloader shows the progress-column empty state', await has('Belum ada download'))
await setField('#dl-url', 'https://youtu.be/dQw4w9WgXcQ')
await clickBtn('Fetch info')
check('downloader fetches video info', await waitFor('Never Gonna Give You Up', 60000))
check(
  'downloader format picker lists video formats',
  (await evalJs(`(document.querySelector('#dl-format') || {}).options?.length || 0`)) >= 5,
)
console.log('audio tab:', await evalJs(`(() => { const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='Audio'); if(!b) return 'NOT FOUND'; b.click(); return 'ok' })()`))
check(
  'downloader audio tab lists audio formats',
  (await evalJs(`(document.querySelector('#dl-format') || {}).options?.[0]?.textContent || ''`)).includes('kbps'),
)
console.log('video tab:', await evalJs(`(() => { const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='Video'); if(!b) return 'NOT FOUND'; b.click(); return 'ok' })()`))
console.log('more options:', await clickBtn('More options'))
check('downloader more options reveals custom options', await has('Custom yt-dlp options'))
// Time range slider (Phase 13): no typing — set the start handle to 0:30
// through the native setter and check the label follows.
await evalJs(`(() => { const el = document.querySelector('#dl-range-start'); if (!el) return 'no slider'; const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set; setter.call(el, '30'); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return 'ok' })()`)
await sleep(500)
check(
  'downloader time range slider sets start time without typing',
  (await evalJs(`(document.querySelector('#dl-range-start-label') || {}).textContent || ''`)).includes('0:30'),
)
await setField('#dl-search', 'lofi hip hop radio')
// Exact match: a plain 'Search' would hit the sidebar's 'Search Explorer'
// button first (it renders before the page content) and navigate away.
await clickBtn('Search', true)
// The search runs through yt-dlp and takes a few seconds — poll for the
// results instead of checking immediately (the fetch-info check above
// uses waitFor for the same reason).
let searchReady = false
for (let i = 0; i < 30 && !searchReady; i++) {
  await sleep(1000)
  searchReady = (await evalJs(`document.querySelectorAll('ul li button').length`)) >= 1
}
check('downloader in-app search returns results', searchReady)
console.log('open first search result:', await evalJs(`(() => { const b=document.querySelector('ul li button'); if(!b) return 'NOT FOUND'; b.click(); return 'ok' })()`))
check('search result loads its video info', await waitFor('Select format', 60000))

// Progress bar (Phase 13): re-fetch the short Rick Astley video and run a
// real audio-only download (format 140, ~3.4 MB). The bar must appear the
// moment Download is clicked ('starting' state), move while bytes flow,
// and end at 'Download complete.' — this proves the IPC progress path
// main → renderer, not just the engine.
await setField('#dl-url', 'https://youtu.be/dQw4w9WgXcQ')
await clickBtn('Fetch info')
check('downloader refetches video info for download test', await waitFor('Never Gonna Give You Up', 60000))
console.log('audio tab for download:', await evalJs(`(() => { const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='Audio'); if(!b) return 'NOT FOUND'; b.click(); return 'ok' })()`))
await sleep(500)
// Exact match: a plain 'Download' would hit the sidebar's 'Downloader'.
await clickBtn('Download', true)
let barAppeared = false
for (let i = 0; i < 20 && !barAppeared; i++) {
  await sleep(500)
  barAppeared = (await evalJs(`!!document.querySelector('#dl-progress-bar')`)) === true
}
check('downloader progress bar appears when download starts', barAppeared)
let barMoved = false
for (let i = 0; i < 80 && !barMoved; i++) {
  await sleep(500)
  barMoved =
    (await evalJs(
      `(() => { const b = document.querySelector('#dl-progress-bar'); return b ? parseFloat(b.style.width) || 0 : 0 })()`,
    )) > 0
}
check('downloader progress bar moves while downloading', barMoved)
check('downloader audio download completes', await waitFor('Download complete.', 90000))

/* ---------- Keep-alive (Phase 15): tab switches never reset a page ---------- */
// The download above just completed — the exact bug the user reported was
// the download display vanishing after a tab switch. Leave and come back.
console.log('nav dashboard from downloader:', await clickBtn('Dashboard'))
await sleep(600)
console.log('nav back to downloader:', await clickBtn('Downloader'))
await sleep(600)
check('download-complete state survives a tab switch', await has('Download complete.'))

// Typed-but-unsubmitted inputs survive a round trip.
console.log('nav video for keep-alive:', await clickBtn('Video Scraper'))
await sleep(600)
await setField('input[placeholder*="youtu.be"]', 'https://youtu.be/dQw4w9WgXcQ')
console.log('nav search:', await clickBtn('Search Explorer'))
await sleep(600)
console.log('nav back to video:', await clickBtn('Video Scraper'))
await sleep(600)
check(
  'video input survives a tab switch',
  (await evalJs(`(document.querySelector('input[placeholder*="youtu.be"]') || {}).value || ''`)).includes('dQw4w9WgXcQ'),
)
console.log('nav bulk for keep-alive:', await clickBtn('Bulk Scraper'))
await sleep(600)
await setField('textarea', 'https://youtu.be/dQw4w9WgXcQ')
console.log('nav downloader:', await clickBtn('Downloader'))
await sleep(600)
console.log('nav back to bulk:', await clickBtn('Bulk Scraper'))
await sleep(600)
check(
  'bulk textarea survives a tab switch',
  (await evalJs(`(document.querySelector('textarea') || {}).value || ''`)).includes('dQw4w9WgXcQ'),
)
console.log('nav search for keep-alive:', await clickBtn('Search Explorer'))
await sleep(600)
await setField('input[placeholder*="Search keywords"]', 'keep-alive marker')
console.log('nav video:', await clickBtn('Video Scraper'))
await sleep(600)
console.log('nav back to search:', await clickBtn('Search Explorer'))
await sleep(600)
check(
  'search keywords survive a tab switch',
  (await evalJs(`(document.querySelector('input[placeholder*="Search keywords"]') || {}).value || ''`)) === 'keep-alive marker',
)

/* ---------- Hasil Muse (Phase 15): nav + empty state ---------- */
console.log('nav hasil muse:', await clickBtn('Hasil Muse'))
await sleep(600)
check('hasil muse page renders its title', await has('Hasil Muse'))
// No job is ever sent by this suite (settings are unconfigured), so the
// list stays empty across runs — the empty state is the honest check.
check('hasil muse shows the empty state', await has('Belum ada kiriman'))

/* ---------- Phase 16: neon sidebar collapse + command palette + downloader layout ---------- */
console.log('nav dashboard for sidebar:', await clickBtn('Dashboard'))
await sleep(600)
const sidebarWidth = async () => evalJs(`(document.querySelector('aside') || {}).offsetWidth`)
check('sidebar starts expanded', (await sidebarWidth()) === 240)
console.log('collapse sidebar:', await evalJs(`(() => { const b=[...document.querySelectorAll('button')].find(x=>x.getAttribute('aria-label')==='Ciutkan sidebar'); if(!b) return 'no toggle'; b.click(); return 'ok' })()`))
await sleep(500)
check('sidebar collapses to icons', (await sidebarWidth()) === 64)
console.log('expand sidebar:', await evalJs(`(() => { const b=[...document.querySelectorAll('button')].find(x=>x.getAttribute('aria-label')==='Bentangkan sidebar'); if(!b) return 'no toggle'; b.click(); return 'ok' })()`))
await sleep(500)
check('sidebar expands back', (await sidebarWidth()) === 240)
console.log('open palette:', await evalJs(`(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true })); return !!document.querySelector('input[placeholder*="Lompat ke modul"]') })()`))
await sleep(300)
check(
  'Ctrl+K opens the command palette',
  (await evalJs(`!!document.querySelector('input[placeholder*="Lompat ke modul"]')`)) === true,
)
check('palette lists module descriptions', await has('Blueprints from Muse'))
await evalJs(`(() => { const bg = document.querySelector('.fixed.inset-0'); if (bg) bg.click(); return 'closed' })()`)
await sleep(300)
check(
  'palette closes on backdrop click',
  (await evalJs(`!!document.querySelector('input[placeholder*="Lompat ke modul"]')`)) === false,
)
console.log('nav downloader:', await clickBtn('Downloader'))
await sleep(600)
// (The progress-column empty state is checked at the first Downloader
// visit above, before any download runs — after the download section the
// page shows that download's state instead.)

/* ---------- Dashboard ---------- */
console.log('nav dashboard:', await clickBtn('Dashboard'))
await sleep(1000)
check('dashboard shows real history counts', await has('History entries'))
check('dashboard shows recent history', await has('Recent history'))

check('zero console errors/exceptions during the run', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '))

const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} passed`)
if (failed.length > 0) console.log('FAILED: ' + failed.map((f) => f.name).join(' | '))
ws.close()
process.exit(failed.length > 0 ? 1 : 0)

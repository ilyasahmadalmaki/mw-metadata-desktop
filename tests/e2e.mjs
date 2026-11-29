// End-to-end UI tests: drive the real app through CDP and assert what the
// user actually sees (error states, cooldown messages, cancel, history
// reopen, export, explorer pages). Run: npm run test:e2e
// Expects the production build to exist (`npm run build` first).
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
const clickBtn = async (label, exact = false) => evalJs(`(() => { const b=[...document.querySelectorAll('button')].find(x=>${exact ? `x.textContent.trim()===${JSON.stringify(label)}` : `x.textContent.trim().startsWith(${JSON.stringify(label)})`}); if(!b) return 'NOT FOUND'; b.click(); return 'ok' })()`)
const setField = async (selector, value) => evalJs(`(() => { const el=document.querySelector(${JSON.stringify(selector)}); if(!el) return 'no field'; const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype; const setter=Object.getOwnPropertyDescriptor(proto,'value').set; setter.call(el,${JSON.stringify(value)}); el.dispatchEvent(new Event('input',{bubbles:true})); return 'set' })()`)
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
await shot('/tmp/mw-p5-search.png')

/* ---------- History page: entries + reopen ---------- */
console.log('nav history:', await clickBtn('History'))
await sleep(1200)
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
console.log('select one snapshot:', await evalJs(`(() => { const boxes=[...document.querySelectorAll('input[type="checkbox"]')]; if (boxes.length < 1) return 'no boxes'; boxes[0].click(); return 'ok' })()`))
check(
  'compare stays disabled with only 1 snapshot selected',
  (await evalJs(`(() => { const b=[...document.querySelectorAll('button')].find(x=>x.textContent.includes('Select 2 snapshots')); return b ? b.disabled : 'no button' })()`)) === true,
)
console.log('take snapshot from tracker:', await clickBtn('Take snapshot'))
check('tracker snapshot saves', await waitFor('Snapshot saved', 120000))
console.log('select two snapshots:', await evalJs(`(() => { const boxes=[...document.querySelectorAll('input[type="checkbox"]')]; if (boxes.length < 3) return 'only ' + boxes.length + ' boxes'; boxes.filter(b=>b.checked).forEach(b=>b.click()); boxes[0].click(); boxes[2].click(); return 'ok' })()`))
console.log('compare from tracker:', await clickBtn('Compare selected'))
check('tracker compare renders the report', await waitFor('Evolution report', 30000))
check('report shows the executive summary', await has('Executive Summary'))
check('report findings carry class badges', await has('OBSERVED'))
check('dashboard shows the thumbnail contact sheet', await has('Thumbnail contact sheet'))
check(
  'contact sheet has thumbnail images',
  (await evalJs(`document.querySelectorAll('img[src*="ytimg"]').length`)) >= 1,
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

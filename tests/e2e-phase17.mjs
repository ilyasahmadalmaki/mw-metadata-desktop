// Phase 17 E2E: lock checklist + recipe UI.
// Unlike tests/e2e.mjs (which expects an already-running app), this
// script owns its app lifecycle: it seeds a Phase-16-schema DB first
// (so the boot migration adding locked_name / settings_confirmed is
// exercised), spawns the app on its own --user-data-dir, drives it
// through CDP, then kills it.
// Run: npm run test:e2e-phase17   (needs an X display, e.g. DISPLAY=:99 under Xvfb)
import { spawn } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import initSqlJs from 'sql.js'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const USER_DATA_DIR = '/tmp/mw-e2e-phase17'
const PORT = 9223
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const results = []
function check(name, ok, detail = '') {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}

const PARENT_BLUEPRINT = [
  '# Blueprint Channel — Bass Boosted EDM / Car Music Night Drive',
  '',
  '## 1. Sumber',
  '',
  '- **Video:** 💀 BASS BOOSTED EDM 2026 💀 Extreme Deep Bass | Car Music Mix for Night Drive & Motivation',
  '- **Channel sumber:** BASS DRIVE',
  '- **URL:** https://youtu.be/ntfZ-_VuyA0',
  '',
  '## 2. Nama channel (3 opsi)',
  '',
  '1. **BASSLINE MIDNIGHT** ⭐ (rekomendasi) — bass + night drive.',
  '2. **SUBWOOFER DRIVE** — car audio.',
  '3. **NIGHT PULSE BASS** — malam + energi.',
  '',
  '## 3. Setting YT Studio',
  '',
  '- **Kategori:** Music',
  '- **Bahasa default:** English',
  '',
  '**Deskripsi channel:**',
  '',
  '> Turn up the volume and feel the energy.',
  '>',
  '> New mixes every week.',
  '',
  '## 4. Formula judul',
  '',
  '1. **Emoji + niche caps + tahun + detail + use case**',
  '   Contoh: `💀 BASS BOOSTED PHONK 2026 💀 Heavy Low-End | Car Music Mix for Night Drive & Workout`',
].join('\n')

const RECIPE_BLUEPRINT = [
  '## Judul (3 opsi)',
  '',
  '1. **🔥 BASS BOOSTED TRAP 2026 🔥 Extreme Sub Bass | Car Music Mix for Night Drive & Gym** ⭐ (rekomendasi)',
  '2. **BASS BOOSTED TRAP 2026 | Deep Sub Bass Mix for Night Drive**',
  '3. **TRAP BASS 2026 🔥 Subwoofer Test | Night Drive Music Mix**',
  '',
  '## Deskripsi video',
  '',
  '> Turn up the volume and feel the energy! This trap mix is built for night drives and gym sessions.',
  '',
  '## Tag',
  '',
  'bass boosted trap 2026, trap bass, car music, night drive music',
  '',
  '## Kategori',
  '',
  'Music',
  '',
  '## Thumbnail',
  '',
  'Black sports car on a rainy neon highway at night, cyan + magenta rim light, low front angle, bold text "TRAP BASS".',
  'Bedanya dari sumber: mobil hitam sport, bukan sedan putih; hujan + neon, bukan siang kering.',
].join('\n')

// Seed a Phase-16-schema DB: `locked` exists, `locked_name` and
// `settings_confirmed` do NOT — the app must migrate them on boot.
async function seed() {
  rmSync(USER_DATA_DIR, { recursive: true, force: true })
  mkdirSync(USER_DATA_DIR, { recursive: true })
  const SQL = await initSqlJs({
    locateFile: (file) => path.join(ROOT, 'node_modules', 'sql.js', 'dist', file),
  })
  const db = new SQL.Database()
  db.run(`CREATE TABLE muse_jobs (
    job_id TEXT PRIMARY KEY,
    video_id TEXT NOT NULL,
    title TEXT,
    channel_title TEXT,
    source TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'job',
    parent_job_id TEXT,
    revision_note TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    blueprint TEXT,
    error TEXT,
    locked INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`)
  const insert = `INSERT INTO muse_jobs
    (job_id, video_id, title, channel_title, source, kind, parent_job_id,
     revision_note, status, blueprint, error, locked, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  db.run(insert, [
    'muse-ntfZ-_VuyA0-20261202114049',
    'ntfZ-_VuyA0',
    '💀 BASS BOOSTED EDM 2026 💀 Extreme Deep Bass | Car Music Mix for Night Drive & Motivation',
    'BASS DRIVE',
    'video-page',
    'job',
    null,
    null,
    'done',
    PARENT_BLUEPRINT,
    null,
    0,
    '2026-12-02T11:40:49.000Z',
    '2026-12-02T11:40:49.000Z',
  ])
  db.run(insert, [
    'muse-ntfZ-_VuyA0-20261202114557',
    'ntfZ-_VuyA0',
    '💀 BASS BOOSTED EDM 2026 💀 Extreme Deep Bass | Car Music Mix for Night Drive & Motivation',
    'BASS DRIVE',
    'muse-results',
    'continuation',
    'muse-ntfZ-_VuyA0-20261202114049',
    'genre trap',
    'done',
    RECIPE_BLUEPRINT,
    null,
    0,
    '2026-12-02T11:45:57.000Z',
    '2026-12-02T11:45:57.000Z',
  ])
  writeFileSync(path.join(USER_DATA_DIR, 'history.sqlite'), Buffer.from(db.export()))
  db.close()
}

await seed()

// A previous run's app must be fully gone before we spawn: if it still
// holds port 9223, the new spawn cannot bind it and CDP would attach
// to the STALE app (with the previous run's locked state in memory).
for (let i = 0; i < 10; i++) {
  try {
    await fetch(`http://127.0.0.1:${PORT}/json`)
    console.log('stale app still holds the CDP port — waiting…')
    await sleep(1000)
  } catch {
    break
  }
}

const child = spawn(
  'npx',
  ['electron', '.', '--no-sandbox', `--remote-debugging-port=${PORT}`, `--user-data-dir=${USER_DATA_DIR}`],
  { cwd: ROOT, env: { ...process.env, MW_ALLOW_DEVTOOLS: '1' }, stdio: 'ignore' },
)

let page = null
try {
  for (let i = 0; i < 60; i++) {
    await sleep(1000)
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()
      page = list.find((t) => t.type === 'page')
      if (page) break
    } catch {
      // App not up yet.
    }
  }
  if (!page) throw new Error('app did not expose a CDP page in 60s')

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
  const clickBtn = async (label, exact = false) => evalJs(`(() => { const b=[...document.querySelectorAll('button')].filter(x=>x.offsetParent!==null).find(x=>${exact ? `x.textContent.trim()===${JSON.stringify(label)}` : `x.textContent.trim().startsWith(${JSON.stringify(label)})`}); if(!b) return 'NOT FOUND'; b.click(); return 'ok' })()`)
  const waitFor = async (text, timeoutMs = 30000) => {
    const started = Date.now()
    while (Date.now() - started < timeoutMs) {
      if (await has(text)) return true
      await sleep(500)
    }
    return false
  }
  const visibleCount = async (selector) => evalJs(`[...document.querySelectorAll(${JSON.stringify(selector)})].filter(e=>e.offsetParent!==null).length`)
  const buttonDisabled = async (label) => evalJs(`(() => { const b=[...document.querySelectorAll('button')].filter(x=>x.offsetParent!==null).find(x=>x.textContent.trim().startsWith(${JSON.stringify(label)})); return b ? b.disabled : 'missing' })()`)

  check('bridge present', (await evalJs('typeof window.mw')) === 'object')

  /* ---------- Seeded thread loads, detail shows the blueprint ---------- */
  console.log('nav hasil muse:', await clickBtn('Hasil Muse'))
  check('seeded thread shows its title', await waitFor('BASS BOOSTED EDM 2026'))
  console.log('open thread:', await evalJs(`(() => { const el=[...document.querySelectorAll('[role="button"]')].find(e=>e.offsetParent!==null && e.textContent.includes('BASS BOOSTED EDM 2026')); if(!el) return 'NOT FOUND'; el.click(); return 'ok' })()`))
  check('detail shows the blueprint name section', await waitFor('Nama channel (3 opsi)'))
  check('seeded recipe renders as Video ke-1, not ke-2', await has('Video ke-1'))
  // The header/label use CSS `uppercase`, so innerText returns caps.
  check('recipe section header says Resep video', await has('RESEP VIDEO (1)'))

  /* ---------- Lock checklist: gate, then save ---------- */
  console.log('open lock:', await clickBtn('Kunci'))
  check('lock checklist panel appears', await waitFor('Kunci blueprint — ceklis dulu'))
  check('checklist offers the 3 blueprint names', (await visibleCount('input[type="radio"]')) === 3)
  check('save lock is disabled until the checklist is done', (await buttonDisabled('Simpan kunci')) === true)
  console.log('pick name:', await evalJs(`(() => { const r=[...document.querySelectorAll('input[type="radio"]')].find(e=>e.offsetParent!==null && e.value==='BASSLINE MIDNIGHT'); if(!r) return 'NOT FOUND'; r.click(); return 'ok' })()`))
  console.log('tick settings:', await evalJs(`(() => { const c=[...document.querySelectorAll('input[type="checkbox"]')].find(e=>e.offsetParent!==null); if(!c) return 'NOT FOUND'; c.click(); return 'ok' })()`))
  check('save lock enables once name + tick are set', (await buttonDisabled('Simpan kunci')) === false)
  console.log('save lock:', await clickBtn('Simpan kunci'))
  check('locked badge shows the picked name', await waitFor('Terkunci · BASSLINE MIDNIGHT'))
  check('recipe box asks for video ke-2 next', await waitFor('RESEP VIDEO KE-2'))

  check('no console errors', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '))
  ws.close()
} finally {
  // Wait for the app to actually exit — process.exit() right after
  // kill() would leave it alive, and the next run would attach CDP to
  // the stale app (same port, previous run's state in memory).
  const waitExit = (timeoutMs) =>
    new Promise((resolve) => {
      if (child.exitCode !== null) return resolve(true)
      const timer = setTimeout(() => resolve(false), timeoutMs)
      child.once('exit', () => {
        clearTimeout(timer)
        resolve(true)
      })
    })
  child.kill('SIGTERM')
  if (!(await waitExit(5000))) {
    child.kill('SIGKILL')
    await waitExit(5000)
  }
}

const failed = results.filter((r) => !r.ok).length
console.log(`\n${results.length - failed}/${results.length} passed`)
process.exit(failed === 0 ? 0 : 1)

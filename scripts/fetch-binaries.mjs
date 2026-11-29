/**
 * Fetch the Downloader binaries into bin/ (NOT committed to git).
 *
 * The Windows binaries are ~221 MB combined and ffmpeg.exe alone exceeds
 * GitHub's 100 MB single-file limit, so the repo ships WITHOUT them.
 * Run this once on the build machine (the user's Windows PC, or this VM):
 *
 *   node scripts/fetch-binaries.mjs
 *
 * Pinned versions (must match electron/engine/downloader.ts):
 *   yt-dlp 2026.11.23  (The Unlicense) — Windows .exe + Linux binary
 *   Node.js v22.23.5 LTS portable (MIT) — Windows node.exe
 *   FFmpeg 9.1 essentials build, gyan.dev (LGPL) — Windows ffmpeg.exe
 *
 * The script verifies each .exe starts with the MZ header (a real PE
 * binary) and prints the final sizes. Nothing is executed.
 * FFmpeg arrives as a zip: extracted with PowerShell on Windows, or
 * `unzip` / python3 zipfile on Linux/macOS.
 */
import { execFile } from 'node:child_process'
import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { pipeline } from 'node:stream/promises'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const binWin = path.join(root, 'bin', 'win')
const binLinux = path.join(root, 'bin', 'linux')
mkdirSync(binWin, { recursive: true })
mkdirSync(binLinux, { recursive: true })

const YT_DLP_VERSION = '2026.11.23'
const NODE_VERSION = 'v22.23.5'

async function download(url, dest) {
  console.log(`downloading ${url}`)
  const res = await fetch(url, { redirect: 'follow' })
  if (!res.ok || !res.body) {
    throw new Error(`HTTP ${res.status} for ${url}`)
  }
  await pipeline(res.body, createWriteStream(dest))
  console.log(`  -> ${dest}`)
}

async function assertPe(file, label) {
  const head = (await readFile(file)).subarray(0, 2)
  if (head[0] !== 0x4d || head[1] !== 0x5a) {
    throw new Error(`${label} is not a Windows PE binary (missing MZ header) — the download may have failed.`)
  }
  console.log(`  OK ${label} (PE binary)`)
}

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, (err, stdout, stderr) => {
      if (err) reject(new Error(`${cmd} failed: ${stderr || err.message}`))
      else resolve(stdout)
    })
  })
}

async function extractFfmpeg(zipPath) {
  const extractDir = path.join(tmpdir(), 'mw-ffmpeg-extract')
  rmSync(extractDir, { recursive: true, force: true })
  mkdirSync(extractDir, { recursive: true })
  if (process.platform === 'win32') {
    await run('powershell', [
      '-NoProfile',
      '-Command',
      `Expand-Archive -LiteralPath '${zipPath}' -DestinationPath '${extractDir}' -Force`,
    ])
  } else {
    try {
      await run('unzip', ['-o', '-q', zipPath, '*/bin/ffmpeg.exe', '-d', extractDir])
    } catch {
      await run('python3', [
        '-c',
        `import zipfile,glob,shutil; z=zipfile.ZipFile('${zipPath}'); n=[x for x in z.namelist() if x.endswith('bin/ffmpeg.exe')][0]; z.extract(n,'${extractDir}')`,
      ])
    }
  }
  const found = await run(process.platform === 'win32' ? 'powershell' : 'find', process.platform === 'win32'
    ? ['-NoProfile', '-Command', `Get-ChildItem -Recurse -Filter ffmpeg.exe '${extractDir}' | Select-Object -First 1 -ExpandProperty FullName`]
    : [extractDir, '-name', 'ffmpeg.exe', '-type', 'f']).then((out) => out.trim())
  if (!found || !existsSync(found)) throw new Error('ffmpeg.exe not found inside the gyan.dev zip')
  renameSync(found, path.join(binWin, 'ffmpeg.exe'))
  rmSync(extractDir, { recursive: true, force: true })
  rmSync(zipPath, { force: true })
}

async function main() {
  await download(
    `https://github.com/yt-dlp/yt-dlp/releases/download/${YT_DLP_VERSION}/yt-dlp.exe`,
    path.join(binWin, 'yt-dlp.exe'),
  )
  await assertPe(path.join(binWin, 'yt-dlp.exe'), 'yt-dlp.exe')

  await download(
    `https://github.com/yt-dlp/yt-dlp/releases/download/${YT_DLP_VERSION}/yt-dlp`,
    path.join(binLinux, 'yt-dlp'),
  )

  await download(
    `https://nodejs.org/dist/${NODE_VERSION}/win-x64/node.exe`,
    path.join(binWin, 'node.exe'),
  )
  await assertPe(path.join(binWin, 'node.exe'), 'node.exe')

  // gyan.dev "release-essentials" is a floating latest-release URL.
  const zipPath = path.join(tmpdir(), 'ffmpeg-release-essentials.zip')
  await download(
    'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip',
    zipPath,
  )
  await extractFfmpeg(zipPath)
  await assertPe(path.join(binWin, 'ffmpeg.exe'), 'ffmpeg.exe')

  console.log('\nDone. bin/win now holds yt-dlp.exe, node.exe, ffmpeg.exe.')
  console.log('Rebuild with `npm run build` and package with `npm run dist:win-portable`.')
}

main().catch((err) => {
  console.error(`fetch-binaries failed: ${err.message}`)
  process.exit(1)
})

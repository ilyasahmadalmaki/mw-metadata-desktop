/**
 * Copy the sql.js WebAssembly binary next to the compiled Electron output so
 * the history store can load it at runtime (dev build). The packaged app
 * ships the same file via electron-builder `extraResources` (see
 * electron-builder.yml); `locateWasm()` in engine/history.ts checks both.
 */
import { copyFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(fileURLToPath(new URL('../package.json', import.meta.url)))
const from = path.join(root, 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm')
const to = path.join(root, 'dist-electron', 'sql-wasm.wasm')

await mkdir(path.dirname(to), { recursive: true })
await copyFile(from, to)
console.log('copy-sql-wasm: sql-wasm.wasm -> dist-electron/')

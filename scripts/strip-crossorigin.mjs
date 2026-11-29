/**
 * Post-build fix for file:// loading.
 *
 * Vite emits `crossorigin` on the entry <script> and the stylesheet <link>.
 * Chromium fetches those with CORS mode, which fails for file:// URLs, so the
 * renderer silently never mounts (blank window, no exception). The production
 * window loads dist/index.html via file://, so strip the attribute.
 * Dev mode (vite server over http) is unaffected.
 */
import { readFileSync, writeFileSync } from 'node:fs'

const target = new URL('../dist/index.html', import.meta.url)
const html = readFileSync(target, 'utf-8')
const stripped = html.replaceAll(' crossorigin', '')
if (stripped !== html) {
  writeFileSync(target, stripped)
  console.log('strip-crossorigin: removed crossorigin from dist/index.html')
} else {
  console.log('strip-crossorigin: nothing to strip')
}

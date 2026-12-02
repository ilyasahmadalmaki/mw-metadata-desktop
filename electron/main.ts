/**
 * BRINGAS METADATA — Electron main process (Phase 2: foundation).
 * Security posture (per brief §3):
 *  - contextIsolation: true
 *  - nodeIntegration: false
 *  - sandbox: true
 *  - frameless window with IPC-driven window controls
 *  - no Node APIs exposed to the renderer except the preload bridge
 *
 * ESM throughout (package.json has "type": "module").
 */
import { app, BrowserWindow } from 'electron'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { registerIpc } from './ipc.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const isDev = process.env.MW_DEV === '1'

/**
 * DevTools lock (Phase 16): the shipped app must not be openable with
 * F12 / Ctrl+Shift+I — casual runtime tampering (console, element
 * inspection, bridge poking) stays shut. Dev mode keeps DevTools, and
 * automated UI tests can opt back in with MW_ALLOW_DEVTOOLS=1 (the
 * production build the E2E suite drives needs the CDP port).
 * Honest limit: this stops runtime snooping, not a determined unpack
 * of the asar — no Electron app can promise that. Secrets (bot token,
 * bell key) are never in the shipped code, only in the user's own
 * Settings, so there is nothing to steal from the bundle.
 */
const allowDevTools = isDev || process.env.MW_ALLOW_DEVTOOLS === '1'

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 640,
    frame: false,
    backgroundColor: '#0b0b0e',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: allowDevTools,
    },
  })

  if (!allowDevTools) {
    // Block the DevTools shortcuts even if something calls for them:
    // F12, Ctrl+Shift+I (inspect), Ctrl+Shift+J (console),
    // Ctrl+Shift+C (inspect element).
    win.webContents.on('before-input-event', (event, input) => {
      const mod = input.control || input.meta
      const key = input.key.toUpperCase()
      if (
        input.key === 'F12' ||
        (mod && input.shift && (key === 'I' || key === 'J' || key === 'C'))
      ) {
        event.preventDefault()
      }
    })
    win.webContents.on('devtools-opened', () => {
      win.webContents.closeDevTools()
    })
  }

  registerIpc(win)

  if (isDev) {
    void win.loadURL('http://localhost:5173')
  } else {
    void win.loadFile(path.join(__dirname, '..', '..', 'dist', 'index.html'))
  }

  win.once('ready-to-show', () => {
    win.show()
  })

  return win
}

void app.whenReady().then(() => {
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

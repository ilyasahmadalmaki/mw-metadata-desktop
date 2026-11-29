/**
 * Typed accessor for the preload bridge (`window.mw`).
 * Throws a clear error if the bridge is missing (e.g. page opened outside
 * Electron), instead of failing silently somewhere downstream.
 */
export function mw(): Window['mw'] {
  if (typeof window === 'undefined' || !window.mw) {
    throw new Error('MW bridge is not available — this page must run inside MW Metadata Desktop.')
  }
  return window.mw
}

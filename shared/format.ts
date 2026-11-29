/**
 * Time formatting for the app: every time the user sees is shown in WIB
 * (Asia/Jakarta, UTC+7, no daylight saving), because that is where the user
 * lives. YouTube's API returns UTC ISO strings; the raw ISO is what gets
 * stored and exported, and only the *display* converts to WIB.
 *
 * Pure functions with no Electron/Node imports, so both the renderer and the
 * main process (and the unit tests) can use them.
 */

const WIB_TIME_ZONE = 'Asia/Jakarta'

const fullFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: WIB_TIME_ZONE,
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

const timeFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: WIB_TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

function toDate(iso: string | null | undefined): Date | null {
  if (!iso) return null
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? null : date
}

/** "25 Oct 2009, 13:57 WIB" — the full upload/publish/created timestamp. */
export function formatWib(iso: string | null | undefined): string | null {
  const date = toDate(iso)
  return date ? `${fullFormat.format(date)} WIB` : null
}

/** "13:57 WIB" — time only, for "last checked" style lines. */
export function formatWibTime(iso: string | null | undefined): string | null {
  const date = toDate(iso)
  return date ? `${timeFormat.format(date)} WIB` : null
}

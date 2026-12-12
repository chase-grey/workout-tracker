/**
 * What a failed push of the outbox comes to, for Settings and for retrying.
 *
 * Issue #80: Settings read "Couldn't save. 30 entries are kept on this device.
 * NetworkError when attempting to fetch resource." That last line is Firefox's
 * whole account of a request that never got an answer: no connection, a drop
 * as the phone slept, or a backend that answered with an error page. It says
 * nothing to act on, and the outbox only tried again when the app came back
 * on screen or the phone came back online, so a phone left open saw it stand.
 *
 * So a push that failed only for want of an answer is a `network` failure: the
 * panel says the backend couldn't be reached and the outbox tries again by
 * itself, sooner at first and then less often (`retryDelayMs`). Any other
 * failure is the backend refusing a write, and its message is the one line
 * that says what to fix, so it is shown as it is and preferred over a network
 * failure in the same push.
 */

export type SaveFailure = { kind: 'network' | 'backend'; message: string }

/**
 * A fetch that got no answer, in each engine's words: Firefox's NetworkError,
 * Chromium's "Failed to fetch", Safari's "Load failed" and lost connection,
 * and the 30-second timeout every request carries.
 */
const NETWORK_PATTERNS = [
  /networkerror/i,
  /failed to fetch/i,
  /load failed/i,
  /network connection was lost/i,
  /network request failed/i,
  /internet connection appears to be offline/i,
  /timed out/i,
  /timeout/i,
]

export function isNetworkFailure(message: string): boolean {
  return NETWORK_PATTERNS.some((p) => p.test(message))
}

/**
 * Writes in a row that got no answer before a push stops and leaves the rest
 * queued for the retry: by then the backend can't be reached, and each write
 * after would fail the same way, after up to 30 seconds. One alone can be a
 * write the backend chokes on, so the push goes on past it.
 */
export const GIVE_UP_AFTER_UNANSWERED = 2

/** The run of unanswered writes after one more write: `null` for one that landed. */
export function unansweredRun(run: number, failure: string | null): number {
  return failure !== null && isNetworkFailure(failure) ? run + 1 : 0
}

/** One push's failures as one: null when nothing failed. */
export function summarizeFailures(messages: string[]): SaveFailure | null {
  if (messages.length === 0) return null
  const refused = messages.find((m) => !isNetworkFailure(m))
  if (refused !== undefined) return { kind: 'backend', message: refused }
  return { kind: 'network', message: messages[messages.length - 1] }
}

/** How long the outbox waits before trying again, by how many tries have failed in a row. */
export const RETRY_DELAYS_MS = [15_000, 30_000, 60_000, 2 * 60_000, 5 * 60_000]

export function retryDelayMs(failedTries: number): number {
  const i = Math.max(0, Math.min(Math.floor(failedTries), RETRY_DELAYS_MS.length - 1))
  return RETRY_DELAYS_MS[i]
}

/** "1 entry is" / "30 entries are". */
export function entriesWaiting(pending: number): string {
  return pending === 1 ? '1 entry is' : `${pending} entries are`
}

/** The panel's first line. */
export function failureHeadline(failure: SaveFailure, pending: number, online: boolean): string {
  const waiting = entriesWaiting(pending)
  if (failure.kind === 'backend') return `Couldn't save. ${waiting} kept on this device.`
  const reason = online ? "Couldn't reach the backend." : 'No connection.'
  return `${reason} ${waiting} kept on this device and will send when it's back.`
}

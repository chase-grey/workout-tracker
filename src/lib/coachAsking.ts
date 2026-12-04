/**
 * Which thread is waiting on an answer from the coach, kept on the device.
 *
 * An answer is asked for by the page, and a phone puts the page away: it
 * freezes it in the background and, soon after, throws it out. A question
 * sent just before that used to sit in the thread unanswered for good (Chase,
 * 2026-12-04: "it didn't run if it's in the background"). The mark is made
 * when a question goes and wiped when its answer, or its error, is on screen,
 * so a mark still here when the app loads means an answer never came, and the
 * coach is asked again (see `resumePoint` in lib/coachThread).
 */

/** A question left unanswered for longer than this is not asked again. */
export const WAITING_MS = 24 * 60 * 60 * 1000

const KEY = 'wt:coachAsking'

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

const deviceStore = (): Store | undefined => {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage
  } catch {
    return undefined
  }
}

export function markAsking(chatId: string, now: number = Date.now(), store: Store | undefined = deviceStore()): void {
  try {
    store?.setItem(KEY, JSON.stringify({ id: chatId, at: now }))
  } catch {
    // Storage full or blocked: the question is still answered while the page lives.
  }
}

export function clearAsking(store: Store | undefined = deviceStore()): void {
  try {
    store?.removeItem(KEY)
  } catch {
    // Nothing to wipe.
  }
}

/** The chat still waiting on its answer, or null when none is or it has waited too long. */
export function askingId(now: number = Date.now(), store: Store | undefined = deviceStore()): string | null {
  try {
    const kept = JSON.parse(store?.getItem(KEY) ?? 'null') as { id?: unknown; at?: unknown } | null
    if (!kept || typeof kept.id !== 'string' || typeof kept.at !== 'number') return null
    return kept.at <= now && now - kept.at <= WAITING_MS ? kept.id : null
  } catch {
    return null
  }
}

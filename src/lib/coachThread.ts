/**
 * What the coach is given of the conversation so far, decided here rather than
 * by a switch (Chase, 2026-12-04: "get rid of keep context & manage context
 * automatically").
 *
 * A message always carries the thread it was typed under. Two things keep that
 * from growing without end or colouring an unrelated question a day later: a
 * thread left alone for THREAD_IDLE_MS is finished, and the next message
 * starts a new one; and of a long thread only the newest HISTORY_CHARS are
 * sent, whole turns at a time, while the screen keeps all of it.
 */

/** A thread nobody has added to for this long is over. */
export const THREAD_IDLE_MS = 60 * 60 * 1000

/** Characters of earlier turns sent along with a new message. */
export const HISTORY_CHARS = 24_000

/** Whether a thread last added to at `lastAt` has been left long enough to be over. */
export function threadLapsed(lastAt: number | null, now: number = Date.now()): boolean {
  return lastAt != null && now - lastAt > THREAD_IDLE_MS
}

type ThreadTurn = { role: 'user' | 'assistant' | 'system'; content: string; error?: boolean }

/**
 * The earlier turns to send with a new message: what was said, newest back to
 * the budget, starting on something the user said.
 *
 * The app's own notes (a filed issue, a proposal card) and an answer that was
 * an error are not things the coach said, so they are never sent. The newest
 * exchange always goes, however long it is: it is what a follow-up is about.
 */
export function turnsToSend<T extends ThreadTurn>(turns: T[], budget: number = HISTORY_CHARS): T[] {
  const said = turns.filter((t) => t.role !== 'system' && !t.error)
  let from = said.length
  let chars = 0
  while (from > 0) {
    chars += said[from - 1].content.length
    // Past the budget, stop once the newest question and its answer are in.
    if (chars > budget && said.length - from >= 2) break
    from--
  }
  while (from < said.length && said[from].role !== 'user') from++
  return said.slice(from)
}

type KeptLike = {
  id: string
  updatedAt: string
  turns: { role: 'user' | 'assistant' | 'system'; content: string; error?: boolean; proposal?: { changes: string[]; status: string } }[]
}

const STATUS_WORDS: Record<string, string> = {
  pending: 'not answered',
  approved: 'approved',
  rejected: 'rejected',
}

/**
 * The thread to carry on with after the app was closed or reloaded: the newest
 * kept chat, if it has not lapsed. A proposal comes back as a note of what it
 * was and how it was answered, since the plan it would have saved was never
 * kept and nothing in a restored thread can be approved.
 */
export function threadToResume<C extends KeptLike>(
  chats: C[],
  now: number = Date.now(),
): { id: string; lastAt: number; turns: ThreadTurn[] } | null {
  const newest = chats.reduce<C | null>((a, c) => (a == null || c.updatedAt > a.updatedAt ? c : a), null)
  if (!newest) return null
  const lastAt = Date.parse(newest.updatedAt)
  if (!Number.isFinite(lastAt) || lastAt > now || threadLapsed(lastAt, now)) return null
  return {
    id: newest.id,
    lastAt,
    turns: newest.turns.map((t) =>
      t.proposal
        ? {
            role: 'system' as const,
            content: `${t.content}: ${t.proposal.changes.join('; ')} (${STATUS_WORDS[t.proposal.status] ?? t.proposal.status})`,
          }
        : { role: t.role, content: t.content, ...(t.error ? { error: true } : {}) },
    ),
  }
}

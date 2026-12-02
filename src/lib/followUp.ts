/**
 * Whether a message sent with "keep context" off is a reply to the answer on
 * screen rather than a new question.
 *
 * With the switch off every message starts a fresh thread, so an answer is
 * never coloured by whatever was asked before it. A reply to that answer is
 * another matter: "wait you should have access to body fat % data" (2026-11-28)
 * went to the coach on its own, as a new past chat, and the coach could not
 * tell what it was answering. A message that reads as a reply, sent while the
 * last answer is still fresh, carries on the thread on screen instead.
 */

/** How long after the last turn a reply still counts as one. */
export const FOLLOW_UP_WINDOW_MS = 15 * 60_000

type ThreadTurn = { role: 'user' | 'assistant' | 'system'; content: string }

// Words a reply opens with: an objection, a correction, a yes or no, a "why",
// or a pointer back at what was just said.
const OPENERS =
  /^(wait|but|no|nope|nah|yes|yeah|yep|yup|ok|okay|k|actually|hm+|huh|and|also|so|then|why|how come|what about|how about|really|are you sure|you|your|that|that's|thats|this|those|these|it|it's|its|they|same|instead|thanks|thank you|thx|nvm|never ?mind|sorry|correct|wrong|not|what do you mean|i meant|i mean|i said|i asked|i did|i already|isn't|isnt|doesn't|doesnt|don't|dont|can't|cant|shouldn't|shouldnt|ah|oh|ohh+|hold on|more|less|shorter|longer|try again|again|go on|continue|elaborate|explain)\b/i

// Phrases anywhere in the message that only make sense after an answer.
const REFERS_BACK =
  /\b(you said|you just|you told me|you mentioned|you suggested|you should have|you do have|you have access|your (last|previous|earlier) (answer|reply|message)|your answer|that answer|that one|the (first|second|third|last) one|as i said|like i said|i meant|above|earlier|instead of that|what you said)\b/i

export function readsAsReply(text: string): boolean {
  const t = text.trim().replace(/^[\s"'“‘(]+/, '')
  if (!t) return false
  return OPENERS.test(t) || REFERS_BACK.test(t)
}

/**
 * Whether `text` continues `turns` though "keep context" is off: there must be
 * an answer on screen, its last turn no older than the window, and the message
 * must read as a reply to it.
 */
export function continuesThread(
  text: string,
  turns: ThreadTurn[],
  lastAt: number | null,
  now: number = Date.now(),
): boolean {
  if (!turns.some((t) => t.role === 'assistant')) return false
  return threadIsFresh(lastAt, now) && readsAsReply(text)
}

/** Whether a thread last touched at `lastAt` is still fresh enough to be replied to. */
export function threadIsFresh(lastAt: number | null, now: number = Date.now()): boolean {
  return lastAt != null && now >= lastAt && now - lastAt <= FOLLOW_UP_WINDOW_MS
}

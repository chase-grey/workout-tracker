/**
 * What is starred on Progress (issue #82): starred things are pinned to the top
 * of the tab, just under the reached goals.
 *
 * Two kinds of thing can be starred, kept in one list:
 * - a card of the page's stack (`lifts`, `timeSpent`, …), by its card id;
 * - a block of the goals card (the body weight chart and its goals, a ladder, a
 *   goal standing alone), by `goal:` and the block's key.
 *
 * The goals card itself is the host the pinned cards are drawn in, under its
 * reached band, so it isn't starred. With the goals card taken off there's no
 * band to sit under, and the starred cards lead the page instead.
 *
 * Pure module — no React/DOM.
 */

export const GOAL_STAR_PREFIX = 'goal:'

/** The star key of a block in the goals card. */
export const goalStarKey = (blockKey: string): string => `${GOAL_STAR_PREFIX}${blockKey}`

/** The body weight block: the weigh-in chart, its goals and the body fat charts under them. */
export const BODY_WEIGHT_STAR = goalStarKey('bodyweight')

/**
 * What ships starred when nothing has been stored. The owner asked for body
 * weight by name (issue #82); everyone else starts with nothing pinned.
 */
export function starredOf(stored: readonly string[] | undefined, owner: boolean): string[] {
  if (stored) return [...stored]
  return owner ? [BODY_WEIGHT_STAR] : []
}

export function isStarred(starred: readonly string[], id: string): boolean {
  return starred.includes(id)
}

/** The list after one tap on `id`'s star: put on the end, or taken off. */
export function withStarToggled(starred: readonly string[], id: string): string[] {
  return starred.includes(id) ? starred.filter((s) => s !== id) : [...starred, id]
}

/**
 * The page's shown cards split into the starred ones the host draws under its
 * reached band (`pinned`, in page order) and the rest the stack draws (`rest`).
 * With no host showing, nothing is pinned away and the starred cards go to the
 * front of `rest`.
 */
export function pinStarred(
  shown: readonly string[],
  starred: readonly string[],
  host: string,
): { pinned: string[]; rest: string[] } {
  const starredHere = shown.filter((id) => id !== host && starred.includes(id))
  if (shown.includes(host)) {
    return { pinned: starredHere, rest: shown.filter((id) => !starredHere.includes(id)) }
  }
  return { pinned: [], rest: [...starredHere, ...shown.filter((id) => !starredHere.includes(id))] }
}

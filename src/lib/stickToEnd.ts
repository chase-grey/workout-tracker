/**
 * Whether a thread that grows at the bottom should follow its own end.
 *
 * It follows until the reader scrolls up, and takes up following again when
 * they come back down to the end (Chase, 2026-12-04: the coach "keeps
 * scrolling me down mid typing"). Scrolling up is the only thing that lets go:
 * a scroller that got shorter under a keyboard, or longer under a new line of
 * the answer, has not been moved by anyone.
 */
export type Follow = { stick: boolean; top: number }

/** How near the end still counts as at it. */
export const END_SLACK_PX = 48

export function followEnd(
  prev: Follow,
  at: { top: number; height: number; client: number },
): Follow {
  const atEnd = at.height - at.top - at.client <= END_SLACK_PX
  const movedUp = at.top < prev.top - 1
  return { stick: atEnd ? true : movedUp ? false : prev.stick, top: at.top }
}

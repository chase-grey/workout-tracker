/**
 * Whether a drag down on a sheet's handle, let go after `dy` pixels and `ms`
 * milliseconds, closes the sheet. A long pull does, however slow; so does a
 * short flick. Anything less springs back, so resting a thumb on the bar or
 * nudging it closes nothing.
 */
export const SWIPE_CLOSE_PX = 96
export const FLICK_MIN_PX = 24
/** Pixels per millisecond: a flick, not a drag. */
export const FLICK_SPEED = 0.5

export function swipeCloses(dy: number, ms: number): boolean {
  if (dy >= SWIPE_CLOSE_PX) return true
  return dy >= FLICK_MIN_PX && ms > 0 && dy / ms >= FLICK_SPEED
}

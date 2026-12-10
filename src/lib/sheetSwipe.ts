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

/** A drag on the handle: where the finger went down, and when. */
export type SheetDrag = { y: number; at: number }

/** How far down the panel follows the finger: never up past where it sits. */
export function sheetDragOffset(drag: SheetDrag, y: number): number {
  return Math.max(0, y - drag.y)
}

/**
 * Whether letting go at `y`, at `now`, closes the sheet. A gesture the browser
 * took away (`cancelled`) never does: the sheet springs back.
 */
export function sheetDragCloses(drag: SheetDrag, y: number, now: number, cancelled: boolean): boolean {
  return !cancelled && swipeCloses(sheetDragOffset(drag, y), now - drag.at)
}

/**
 * Which events drive the drag for a pointer of this type. A finger is followed
 * by touch events, whose moves the handle cancels so the browser never pans the
 * sheet out from under it. Followed by pointer events alone, the workout
 * checklist's bar did nothing on the phone (issue #74, 2026-12-09): the pan
 * took the gesture, the pointer was cancelled, and a cancel springs back. A
 * mouse or a pen is followed by pointer events.
 */
export function dragFollows(pointerType: string): 'touch' | 'pointer' {
  return pointerType === 'touch' ? 'touch' : 'pointer'
}

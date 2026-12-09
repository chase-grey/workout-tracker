// How tall the coach's composer stands (issue #71).
//
// The field starts one line high and grows with what is typed, up to about
// seven lines. A short screen, or one with the keyboard up, gets fewer: the
// field never takes more than a share of what is visible, so the thread keeps
// some of the screen. Past its cap the field stops growing and scrolls inside.

/** The most lines the composer grows to on a screen with room for them. */
export const COMPOSER_MAX_LINES = 7

/** The most of the visible height the composer may stand. */
export const COMPOSER_SCREEN_SHARE = 0.4

export interface ComposerBox {
  /** The height of one line of text, in px. */
  lineHeight: number
  /** Top and bottom padding and border together, in px. */
  chrome: number
  /** The smallest the field stands (its one-line height), in px. */
  minHeight: number
  /** The height of the screen that can be seen right now, keyboard taken out, in px. */
  visibleHeight: number
}

/** The tallest the field may stand on this screen, in px. Never under one line. */
export function composerCap(box: ComposerBox): number {
  const lines = box.lineHeight * COMPOSER_MAX_LINES + box.chrome
  const room = box.visibleHeight > 0 ? Math.floor(box.visibleHeight * COMPOSER_SCREEN_SHARE) : lines
  return Math.max(box.minHeight, Math.min(lines, room))
}

/**
 * The height to give the field for content that wants `contentHeight` px
 * (its scrollHeight, padding included), and whether it scrolls at that height.
 */
export function composerHeight(contentHeight: number, box: ComposerBox): { height: number; scrolls: boolean } {
  const cap = composerCap(box)
  const want = Math.max(box.minHeight, Math.ceil(contentHeight))
  return want > cap ? { height: cap, scrolls: true } : { height: want, scrolls: false }
}

/** How tall the coach's composer may grow before it scrolls inside itself.
 *
 * It scales with the screen, not the window: the keyboard shrinks the window
 * the moment the field is reached for, and the cap shouldn't move while you
 * type. About 6 lines on a Pixel 10 Pro (a screen around 920 points tall),
 * more on taller phones, fewer on shorter ones. */

/** Points of screen height per line the composer may take. */
export const SCREEN_PER_LINE = 150
export const MIN_COMPOSER_LINES = 3
export const MAX_COMPOSER_LINES = 10
/** What a screen that reports no height gets: the Pixel's. */
export const FALLBACK_COMPOSER_LINES = 6

export function maxComposerLines(screenHeight: number): number {
  if (!Number.isFinite(screenHeight) || screenHeight <= 0) return FALLBACK_COMPOSER_LINES
  const lines = Math.round(screenHeight / SCREEN_PER_LINE)
  return Math.min(MAX_COMPOSER_LINES, Math.max(MIN_COMPOSER_LINES, lines))
}

/** The field's height for content `scrollHeight` tall: never under one line,
 * never over `lines` of them. `padding` is the field's top and bottom padding
 * together. */
export function composerHeight(scrollHeight: number, lineHeight: number, padding: number, lines: number): number {
  const min = lineHeight + padding
  const max = lineHeight * lines + padding
  return Math.min(max, Math.max(min, scrollHeight))
}

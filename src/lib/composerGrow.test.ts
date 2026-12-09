import { describe, expect, it } from 'vitest'
import { COMPOSER_MAX_LINES, composerCap, composerHeight, type ComposerBox } from './composerGrow'

// text-base: 24px lines, 10px padding top and bottom, a 44px one-line field.
const box = (visibleHeight: number): ComposerBox => ({ lineHeight: 24, chrome: 20, minHeight: 44, visibleHeight })
const lines = (n: number) => n * 24 + 20

describe('composerHeight', () => {
  it('stands one line high when empty', () => {
    expect(composerHeight(lines(1), box(800))).toEqual({ height: 44, scrolls: false })
    expect(composerHeight(0, box(800))).toEqual({ height: 44, scrolls: false })
  })

  it('grows a line at a time with what is typed', () => {
    for (let n = 1; n <= COMPOSER_MAX_LINES; n++) {
      expect(composerHeight(lines(n), box(900))).toEqual({ height: lines(n), scrolls: false })
    }
  })

  it('stops at seven lines on a tall screen and scrolls past them', () => {
    expect(COMPOSER_MAX_LINES).toBe(7)
    expect(composerHeight(lines(12), box(900))).toEqual({ height: lines(7), scrolls: true })
  })

  it('stops sooner when the keyboard leaves little screen', () => {
    // A phone with the keyboard up: 420px visible leaves room for six lines, not seven.
    const cap = composerCap(box(420))
    expect(cap).toBeLessThan(lines(7))
    expect(cap).toBeGreaterThanOrEqual(lines(5))
    expect(composerHeight(lines(7), box(420))).toEqual({ height: cap, scrolls: true })
  })

  it('never stands under one line, however small the screen', () => {
    expect(composerCap(box(60))).toBe(44)
    expect(composerHeight(lines(3), box(60))).toEqual({ height: 44, scrolls: true })
  })

  it('takes seven lines when the screen height is unknown', () => {
    expect(composerCap(box(0))).toBe(lines(7))
  })
})

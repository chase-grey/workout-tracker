import { describe, expect, it } from 'vitest'
import { composerHeight, maxComposerLines } from './composerLines'

describe('maxComposerLines', () => {
  it('gives a Pixel 10 Pro about six lines', () => {
    expect(maxComposerLines(918)).toBe(6)
    expect(maxComposerLines(915)).toBe(6)
  })

  it('gives taller phones more and shorter phones fewer', () => {
    expect(maxComposerLines(1000)).toBeGreaterThan(6)
    expect(maxComposerLines(667)).toBeLessThan(6)
  })

  it('stays within bounds', () => {
    expect(maxComposerLines(200)).toBe(3)
    expect(maxComposerLines(2160)).toBe(10)
  })

  it('falls back to six for a screen that reports nothing', () => {
    expect(maxComposerLines(0)).toBe(6)
    expect(maxComposerLines(Number.NaN)).toBe(6)
  })
})

describe('composerHeight', () => {
  it('is one line when empty', () => {
    expect(composerHeight(0, 24, 20, 6)).toBe(44)
  })

  it('grows with the text', () => {
    expect(composerHeight(24 * 3 + 20, 24, 20, 6)).toBe(92)
  })

  it('stops at the cap and scrolls beyond it', () => {
    expect(composerHeight(24 * 20 + 20, 24, 20, 6)).toBe(24 * 6 + 20)
  })
})

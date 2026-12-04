import { describe, expect, it } from 'vitest'
import { swipeCloses } from './sheetSwipe'

describe('swipeCloses', () => {
  it('closes on a long pull, however slow', () => {
    expect(swipeCloses(96, 2000)).toBe(true)
    expect(swipeCloses(300, 5000)).toBe(true)
  })

  it('closes on a short flick', () => {
    expect(swipeCloses(40, 60)).toBe(true)
  })

  it('springs back from a nudge, a slow short drag, or a thumb at rest', () => {
    expect(swipeCloses(10, 10)).toBe(false)
    expect(swipeCloses(60, 800)).toBe(false)
    expect(swipeCloses(0, 400)).toBe(false)
  })
})

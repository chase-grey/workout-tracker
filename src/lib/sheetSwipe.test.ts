import { describe, expect, it } from 'vitest'
import { dragFollows, sheetDragCloses, sheetDragOffset, swipeCloses } from './sheetSwipe'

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

describe('a drag on the handle', () => {
  const drag = { y: 100, at: 1000 }

  it('follows the finger down, never up', () => {
    expect(sheetDragOffset(drag, 160)).toBe(60)
    expect(sheetDragOffset(drag, 40)).toBe(0)
  })

  it('closes on a pull let go, springs back when the browser took it', () => {
    expect(sheetDragCloses(drag, 250, 2500, false)).toBe(true)
    expect(sheetDragCloses(drag, 250, 2500, true)).toBe(false)
    expect(sheetDragCloses(drag, 90, 1100, false)).toBe(false)
  })

  // Issue #74: a finger followed by pointer events alone lost the gesture to
  // the browser's pan on the phone, and the bar did nothing.
  it('follows a finger by touch events and a mouse or pen by pointer events', () => {
    expect(dragFollows('touch')).toBe('touch')
    expect(dragFollows('mouse')).toBe('pointer')
    expect(dragFollows('pen')).toBe('pointer')
  })
})

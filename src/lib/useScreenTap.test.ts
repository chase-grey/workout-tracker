import { describe, expect, it } from 'vitest'
import { MIN_TAP_ZONE_PX, tapZoneCramped, tapZoneWantsButton } from './useScreenTap'

describe('tapZoneCramped', () => {
  it('asks for the done button when the cards leave no blank space', () => {
    expect(tapZoneCramped(0)).toBe(true)
    expect(tapZoneCramped(MIN_TAP_ZONE_PX - 1)).toBe(true)
  })

  it('leaves the blank space as the target when there is room to aim at', () => {
    expect(tapZoneCramped(MIN_TAP_ZONE_PX)).toBe(false)
    expect(tapZoneCramped(400)).toBe(false)
  })
})

describe('tapZoneWantsButton', () => {
  it('draws the done button for cards that fill the screen on their own', () => {
    expect(tapZoneWantsButton(true, false)).toBe(true)
  })

  it('leaves it off while the keyboard is up, where Enter is the tap (issue #70)', () => {
    expect(tapZoneWantsButton(true, true)).toBe(false)
  })

  it('never draws it with room to tap', () => {
    expect(tapZoneWantsButton(false, false)).toBe(false)
    expect(tapZoneWantsButton(false, true)).toBe(false)
  })
})

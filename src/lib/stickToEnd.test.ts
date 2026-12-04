import { describe, expect, it } from 'vitest'
import { followEnd } from './stickToEnd'

const box = (top: number, height = 2000, client = 600) => ({ top, height, client })

describe('followEnd', () => {
  it('follows while the reader is at the end', () => {
    expect(followEnd({ stick: true, top: 1400 }, box(1400)).stick).toBe(true)
  })

  it('lets go when the reader scrolls up, and stays let go while the answer grows', () => {
    const up = followEnd({ stick: true, top: 1400 }, box(900))
    expect(up.stick).toBe(false)
    // The answer got longer and nothing moved: still not following.
    expect(followEnd(up, box(900, 2400)).stick).toBe(false)
    // Scrolling down a little, short of the end, is still reading.
    expect(followEnd(up, box(1000, 2400)).stick).toBe(false)
  })

  it('follows again once the reader is back at the end', () => {
    expect(followEnd({ stick: false, top: 900 }, box(1380)).stick).toBe(true)
  })

  it('keeps following when the keyboard shortens the scroller', () => {
    // Same scroll position, 300px less room: nobody scrolled up.
    expect(followEnd({ stick: true, top: 1400 }, box(1400, 2000, 300)).stick).toBe(true)
  })

  it('keeps following through its own scroll down to a longer end', () => {
    const mid = followEnd({ stick: true, top: 1400 }, box(1500, 2600))
    expect(mid.stick).toBe(true)
  })
})

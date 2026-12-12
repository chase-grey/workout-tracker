import { describe, it, expect } from 'vitest'
import { BODY_WEIGHT_STAR, goalStarKey, pinStarred, starredOf, withStarToggled } from './progressStars'

describe('what ships starred', () => {
  it('stars body weight for the owner when nothing is stored', () => {
    expect(starredOf(undefined, true)).toEqual([BODY_WEIGHT_STAR])
    expect(BODY_WEIGHT_STAR).toBe(goalStarKey('bodyweight'))
  })

  it('stars nothing for anyone else', () => {
    expect(starredOf(undefined, false)).toEqual([])
  })

  it('keeps what was stored, an emptied list included', () => {
    expect(starredOf(['lifts'], true)).toEqual(['lifts'])
    expect(starredOf([], true)).toEqual([])
  })
})

describe('a tap on a star', () => {
  it('puts it on, then takes it off', () => {
    const on = withStarToggled([BODY_WEIGHT_STAR], 'lifts')
    expect(on).toEqual([BODY_WEIGHT_STAR, 'lifts'])
    expect(withStarToggled(on, BODY_WEIGHT_STAR)).toEqual(['lifts'])
  })

  it('survives a round trip through stored settings', () => {
    const stored = JSON.parse(JSON.stringify({ progressStarred: withStarToggled([], 'timeSpent') }))
    expect(starredOf(stored.progressStarred, true)).toEqual(['timeSpent'])
  })
})

describe('pinning the starred cards', () => {
  const shown = ['goals', 'muscles', 'lifts', 'timeSpent']

  it('hands the starred cards to the goals card, in page order, and leaves them out of the stack', () => {
    expect(pinStarred(shown, ['timeSpent', 'lifts', BODY_WEIGHT_STAR], 'goals')).toEqual({
      pinned: ['lifts', 'timeSpent'],
      rest: ['goals', 'muscles'],
    })
  })

  it('never pins the goals card into itself', () => {
    expect(pinStarred(shown, ['goals'], 'goals')).toEqual({ pinned: [], rest: shown })
  })

  it('ignores a starred card that is not showing', () => {
    expect(pinStarred(shown, ['calories'], 'goals').pinned).toEqual([])
  })

  it('leads the page with the starred cards when the goals card is off', () => {
    expect(pinStarred(['muscles', 'lifts', 'timeSpent'], ['timeSpent'], 'goals')).toEqual({
      pinned: [],
      rest: ['timeSpent', 'muscles', 'lifts'],
    })
  })
})

import { describe, expect, it } from 'vitest'
import { quarterlyBlock, readQuarterly, saidByUser, withQuarterly } from './quarterly'

const asked = 'the grab bar shows but does not work. fix it and add it to the quarterly, nobody checked that it works'

describe('a note for the quarterly', () => {
  it('rides in the issue as a block of its own', () => {
    expect(withQuarterly('The grab bar does nothing.', { kind: 'miss', words: 'nobody checked\nthat it works', pattern: 'Not looked at' })).toBe(
      'The grab bar does nothing.\n\nFor the quarterly (miss, pattern: Not looked at):\n> nobody checked\n> that it works',
    )
    expect(withQuarterly('', { kind: 'went well', words: 'that was quick' })).toBe('For the quarterly (went well):\n> that was quick')
    expect(withQuarterly('Only a report.')).toBe('Only a report.')
    expect(quarterlyBlock({ kind: 'went well', words: 'x', pattern: 'Not looked at' })).toBe('For the quarterly (went well):\n> x')
  })

  it('takes only his own words, as he said them', () => {
    expect(saidByUser('Nobody checked  that it works', [asked])).toBe(true)
    expect(saidByUser('the control was never verified', [asked])).toBe(false)
    expect(readQuarterly({ kind: 'miss', words: 'nobody checked that it works', pattern: 'not looked at' }, [asked])).toEqual({
      kind: 'miss',
      words: 'nobody checked that it works',
      pattern: 'Not looked at',
    })
    expect(() => readQuarterly({ kind: 'miss', words: 'the control was never verified' }, [asked])).toThrow('copied exactly')
    expect(() => readQuarterly({ kind: 'bug', words: 'nobody checked' }, [asked])).toThrow('kind')
    // A pattern the list does not count is left off, never passed along.
    expect(readQuarterly({ kind: 'miss', words: 'nobody checked', pattern: 'Sloppy' }, [asked])).toEqual({ kind: 'miss', words: 'nobody checked' })
    expect(readQuarterly(undefined, [asked])).toBeUndefined()
  })
})

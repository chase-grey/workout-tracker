import { describe, expect, it } from 'vitest'
import {
  GIVE_UP_AFTER_UNANSWERED,
  RETRY_DELAYS_MS,
  unansweredRun,
  failureHeadline,
  isNetworkFailure,
  retryDelayMs,
  summarizeFailures,
} from './saveFailure'

const FIREFOX = 'NetworkError when attempting to fetch resource.'

describe('isNetworkFailure', () => {
  it('knows a fetch that got no answer in every engine', () => {
    for (const m of [
      FIREFOX,
      'Failed to fetch',
      'Load failed',
      'The network connection was lost.',
      'The operation timed out.',
      'signal timed out',
    ]) expect(isNetworkFailure(m)).toBe(true)
  })

  it('leaves the backend refusing a write alone', () => {
    for (const m of [
      'POST settings failed: 500',
      'POST session failed: Unknown route',
      'POST measurements: backend did not confirm the complete save. Update the backend and retry.',
      'Update the backend to sync body fat readings, then retry. Your reading is saved on this device.',
    ]) expect(isNetworkFailure(m)).toBe(false)
  })
})

describe('summarizeFailures', () => {
  it('is nothing when the whole outbox went', () => {
    expect(summarizeFailures([])).toBeNull()
  })

  it('calls a push that only lost the network a network failure (issue #80)', () => {
    expect(summarizeFailures(Array(30).fill(FIREFOX))).toEqual({ kind: 'network', message: FIREFOX })
  })

  it('shows a refusal over a network failure in the same push, wherever it fell', () => {
    const refused = 'POST settings failed: Unknown route'
    expect(summarizeFailures([refused, FIREFOX, FIREFOX])).toEqual({ kind: 'backend', message: refused })
    expect(summarizeFailures([FIREFOX, refused, FIREFOX])).toEqual({ kind: 'backend', message: refused })
  })
})

describe('unansweredRun', () => {
  it('stops a push after two unanswered writes in a row, not after one', () => {
    let run = 0
    run = unansweredRun(run, FIREFOX)
    expect(run).toBeLessThan(GIVE_UP_AFTER_UNANSWERED)
    run = unansweredRun(run, FIREFOX)
    expect(run).toBeGreaterThanOrEqual(GIVE_UP_AFTER_UNANSWERED)
  })

  it('starts over on a write that landed or was refused', () => {
    expect(unansweredRun(1, null)).toBe(0)
    expect(unansweredRun(1, 'POST settings failed: 500')).toBe(0)
  })
})

describe('retryDelayMs', () => {
  it('tries again soon, then less often, and never stops', () => {
    expect(retryDelayMs(0)).toBe(15_000)
    for (let i = 1; i < RETRY_DELAYS_MS.length; i++) {
      expect(retryDelayMs(i)).toBeGreaterThan(retryDelayMs(i - 1))
    }
    expect(retryDelayMs(1000)).toBe(5 * 60_000)
    expect(retryDelayMs(-1)).toBe(15_000)
  })
})

describe('failureHeadline', () => {
  it('says the backend could not be reached, not that it would not save', () => {
    const line = failureHeadline({ kind: 'network', message: FIREFOX }, 30, true)
    expect(line).toBe("Couldn't reach the backend. 30 entries are kept on this device and will send when it's back.")
    expect(line).not.toMatch(/NetworkError/)
  })

  it('says there is no connection when the phone knows it is offline', () => {
    expect(failureHeadline({ kind: 'network', message: FIREFOX }, 1, false)).toBe(
      "No connection. 1 entry is kept on this device and will send when it's back.",
    )
  })

  it('keeps the old line for a refusal, whose message is shown under it', () => {
    expect(failureHeadline({ kind: 'backend', message: 'x' }, 30, true)).toBe(
      "Couldn't save. 30 entries are kept on this device.",
    )
  })
})

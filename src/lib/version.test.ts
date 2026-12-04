import { describe, expect, it, vi } from 'vitest'
import {
  afterReloadToast,
  IDLE_MS,
  isQuietMoment,
  pullNewWorker,
  settleOnNewest,
  type Moment,
} from './version'

/** A fake container whose registration can be told to swap in a new worker. */
function fakeContainer(reg: { installing?: unknown; waiting?: unknown; retired?: boolean }) {
  const listeners: (() => void)[] = []
  const registration = {
    installing: reg.installing ?? null,
    waiting: reg.waiting ?? null,
    update: vi.fn(async () => undefined),
  }
  return {
    registration,
    takeOver: () => listeners.forEach((l) => l()),
    sw: {
      controller: { state: reg.retired ? 'redundant' : 'activated' } as { state: string } | null,
      addEventListener: (_type: 'controllerchange', listener: () => void) => {
        listeners.push(listener)
      },
      getRegistrations: async () => [registration],
    },
  }
}

describe('pullNewWorker', () => {
  it('waits for the new worker to take over before resolving', async () => {
    const { sw, takeOver } = fakeContainer({ installing: {} })
    let done = false
    const outcome = pullNewWorker(sw)
    const pull = outcome.then(() => (done = true))

    // The update has been kicked off but nothing owns the page yet — resolving
    // here is what made the first tap reload from the old worker's caches.
    await Promise.resolve()
    await Promise.resolve()
    expect(done).toBe(false)

    takeOver()
    await pull
    expect(done).toBe(true)
    await expect(outcome).resolves.toBe('swapped')
  })

  it('resolves right away when there is no newer worker', async () => {
    const { sw, registration } = fakeContainer({})
    // No timeout budget at all: this must not be waiting on one.
    await expect(pullNewWorker(sw, 0)).resolves.toBe('current')
    expect(registration.update).toHaveBeenCalledOnce()
  })

  it('counts a build that finished installing while it was asking', async () => {
    // Found at launch, activated mid-check: nothing installing or waiting, and
    // the check finds nothing newer than it. The takeover is the evidence.
    const { sw, registration, takeOver } = fakeContainer({})
    registration.update.mockImplementationOnce(async () => {
      takeOver()
      return undefined
    })
    await expect(pullNewWorker(sw, 0)).resolves.toBe('swapped')
  })

  it('counts a build that is active but has not claimed the page yet', async () => {
    const { sw, takeOver } = fakeContainer({ retired: true })
    let outcome: string | null = null
    const pull = pullNewWorker(sw).then((o) => (outcome = o))
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
    expect(outcome).toBe(null)
    takeOver()
    await pull
    expect(outcome).toBe('swapped')
  })

  it('does not take a page with no worker serving it for a build behind', async () => {
    const { sw } = fakeContainer({})
    sw.controller = null
    await expect(pullNewWorker(sw, 0)).resolves.toBe('current')
  })

  it('gives up waiting after the timeout so the reload still happens', async () => {
    vi.useFakeTimers()
    try {
      const { sw } = fakeContainer({ waiting: {} })
      const pull = pullNewWorker(sw, 10_000)
      await vi.advanceTimersByTimeAsync(10_000)
      // There is a newer build; the reload is still the way onto it.
      await expect(pull).resolves.toBe('swapped')
    } finally {
      vi.useRealTimers()
    }
  })

  it('still waits when the update check fails', async () => {
    const { sw, registration, takeOver } = fakeContainer({ installing: {} })
    registration.update.mockRejectedValueOnce(new Error('offline'))
    const pull = pullNewWorker(sw)
    takeOver()
    await expect(pull).resolves.toBe('swapped')
  })

  it('says it failed, not that you are current, when no check got through', async () => {
    const { sw, registration } = fakeContainer({})
    registration.update.mockRejectedValueOnce(new Error('offline'))
    await expect(pullNewWorker(sw, 0)).resolves.toBe('failed')
  })
})

describe('settleOnNewest', () => {
  it('asks again and waits for a newer build before the reload', async () => {
    // A build is already in hand; a later deploy is found by asking once more.
    const { sw, registration, takeOver } = fakeContainer({ installing: {} })
    let done = false
    const settle = settleOnNewest(sw).then(() => (done = true))
    await Promise.resolve()
    await Promise.resolve()
    expect(registration.update).toHaveBeenCalledOnce()
    expect(done).toBe(false)

    takeOver()
    await settle
    expect(done).toBe(true)
  })

  it('does not hold the reload when nothing newer is out, or offline', async () => {
    const current = fakeContainer({})
    await settleOnNewest(current.sw, 0)
    const offline = fakeContainer({})
    offline.registration.update.mockRejectedValueOnce(new Error('offline'))
    await settleOnNewest(offline.sw, 0)
  })

  it('gives up on a check that never answers', async () => {
    vi.useFakeTimers()
    try {
      const { sw, registration } = fakeContainer({})
      registration.update.mockReturnValueOnce(new Promise(() => {}))
      let done = false
      void settleOnNewest(sw, 10_000).then(() => (done = true))
      await vi.advanceTimersByTimeAsync(9_999)
      expect(done).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      expect(done).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('isQuietMoment', () => {
  const inUse: Moment = { hidden: false, held: false, touchedSinceShown: true, idleMs: 1000 }

  it('never reloads under someone using the app', () => {
    expect(isQuietMoment(inUse)).toBe(false)
  })

  it('reloads while the app is off screen', () => {
    expect(isQuietMoment({ ...inUse, hidden: true })).toBe(true)
  })

  it('reloads on the way back in, before anything is touched', () => {
    expect(isQuietMoment({ ...inUse, touchedSinceShown: false })).toBe(true)
  })

  it('reloads once the app has been left alone', () => {
    expect(isQuietMoment({ ...inUse, idleMs: IDLE_MS - 1 })).toBe(false)
    expect(isQuietMoment({ ...inUse, idleMs: IDLE_MS })).toBe(true)
  })

  it('never reloads over a workout or a draft, however quiet it is', () => {
    expect(
      isQuietMoment({ hidden: true, held: true, touchedSinceShown: false, idleMs: IDLE_MS * 10 }),
    ).toBe(false)
  })
})

describe('afterReloadToast', () => {
  it('says nothing on a load the app did not trigger', () => {
    expect(afterReloadToast(null, 'abc1234')).toBeNull()
  })

  it('names the new build when the reload landed one', () => {
    expect(afterReloadToast('abc1234', 'def5678')).toBe('updated to def5678')
  })

  it('never calls it the latest when the reload landed the same build', () => {
    // A reload only happens with a newer build in hand, so this one failed.
    expect(afterReloadToast('abc1234', 'abc1234')).toBe('couldn’t update')
  })
})

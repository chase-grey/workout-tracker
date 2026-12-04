import { describe, expect, it } from 'vitest'
import { WAITING_MS, askingId, clearAsking, markAsking } from './coachAsking'

function memory() {
  const kept = new Map<string, string>()
  return {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
  }
}

const now = Date.parse('2026-12-04T18:00:00Z')

describe('the thread waiting on an answer', () => {
  it('is nothing on a device that never asked', () => {
    expect(askingId(now, memory())).toBeNull()
  })

  it('is remembered from the question until the answer', () => {
    const store = memory()
    markAsking('a', now, store)
    expect(askingId(now + 5 * 60 * 1000, store)).toBe('a')
    clearAsking(store)
    expect(askingId(now + 5 * 60 * 1000, store)).toBeNull()
  })

  it('is given up on after a day', () => {
    const store = memory()
    markAsking('a', now, store)
    expect(askingId(now + WAITING_MS, store)).toBe('a')
    expect(askingId(now + WAITING_MS + 1, store)).toBeNull()
  })

  it('reads anything else kept there as nothing', () => {
    const store = memory()
    store.setItem('wt:coachAsking', '{"id":7}')
    expect(askingId(now, store)).toBeNull()
    store.setItem('wt:coachAsking', 'not json')
    expect(askingId(now, store)).toBeNull()
  })
})

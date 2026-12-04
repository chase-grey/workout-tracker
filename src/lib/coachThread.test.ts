import { describe, expect, it } from 'vitest'
import { HISTORY_CHARS, THREAD_IDLE_MS, threadLapsed, threadToResume, turnsToSend } from './coachThread'

const now = Date.parse('2026-12-04T18:00:00Z')
const user = (content: string) => ({ role: 'user' as const, content })
const coach = (content: string) => ({ role: 'assistant' as const, content })

describe('threadLapsed', () => {
  it('holds a thread for the idle window and no longer', () => {
    expect(threadLapsed(now, now)).toBe(false)
    expect(threadLapsed(now - THREAD_IDLE_MS, now)).toBe(false)
    expect(threadLapsed(now - THREAD_IDLE_MS - 1, now)).toBe(true)
  })

  it('has nothing to lapse before the first turn', () => {
    expect(threadLapsed(null, now)).toBe(false)
  })
})

describe('turnsToSend', () => {
  // Issue #56, in the words that were typed: the reply has to arrive with the
  // answer it is replying to.
  it('sends a follow-up with what it follows', () => {
    const thread = [user('how is my cut going?'), coach("I don't have your body fat, but your weight is down 2 lb.")]
    expect(turnsToSend(thread)).toEqual(thread)
  })

  it('leaves out the app’s own notes and answers that were errors', () => {
    const thread = [
      user('file that'),
      { role: 'system' as const, content: 'filed #57' },
      { role: 'assistant' as const, content: 'NetworkError', error: true },
      user('again'),
      coach('done'),
    ]
    expect(turnsToSend(thread).map((t) => t.content)).toEqual(['file that', 'again', 'done'])
  })

  it('sends the newest turns of a long thread, starting on a question', () => {
    const long = 'x'.repeat(HISTORY_CHARS / 4)
    const thread = [user('first'), coach(long), user('second'), coach(long), user('third'), coach(long), user('fourth'), coach(long)]
    const sent = turnsToSend(thread)
    expect(sent.length).toBeLessThan(thread.length)
    expect(sent[0].role).toBe('user')
    expect(sent[sent.length - 1]).toBe(thread[thread.length - 1])
    expect(sent.reduce((n, t) => n + t.content.length, 0)).toBeLessThanOrEqual(HISTORY_CHARS)
  })

  it('always sends the newest exchange, however long it is', () => {
    const huge = 'x'.repeat(HISTORY_CHARS * 2)
    const thread = [user('old'), coach('old answer'), user('paste'), coach(huge)]
    expect(turnsToSend(thread)).toEqual(thread.slice(2))
  })

  it('sends nothing of an empty thread', () => {
    expect(turnsToSend([])).toEqual([])
  })
})

describe('threadToResume', () => {
  const chat = (id: string, updatedAt: string) => ({
    id,
    startedAt: updatedAt,
    updatedAt,
    turns: [
      user('add a set of curls'),
      {
        role: 'system' as const,
        content: 'the coach wants to change your workout plan',
        proposal: { changes: ['curls: 3 sets → 4'], status: 'pending' },
      },
      coach('Proposed, waiting on you.'),
    ],
  })

  it('carries on the newest chat after a reload, inside the idle window', () => {
    const resumed = threadToResume([chat('old', '2026-12-04T10:00:00Z'), chat('new', '2026-12-04T17:30:00Z')], now)
    expect(resumed?.id).toBe('new')
    expect(resumed?.turns.map((t) => t.role)).toEqual(['user', 'system', 'assistant'])
    // Nothing restored can be approved: the proposal is a note of what it was.
    expect(resumed?.turns[1]).toEqual({
      role: 'system',
      content: 'the coach wants to change your workout plan: curls: 3 sets → 4 (not answered)',
    })
  })

  it('starts fresh once the newest chat has lapsed, or with none kept', () => {
    expect(threadToResume([chat('old', '2026-12-04T10:00:00Z')], now)).toBeNull()
    expect(threadToResume([], now)).toBeNull()
  })
})

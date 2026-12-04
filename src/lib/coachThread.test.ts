import { describe, expect, it } from 'vitest'
import { HISTORY_CHARS, THREAD_IDLE_MS, resumePoint, threadLapsed, threadToResume, turnsToSend } from './coachThread'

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

// Chase, 2026-12-04: a question asked just before the app was put away sat in
// the thread unanswered. It is asked again when the app comes back, unless
// asking again would do something twice.
describe('resumePoint', () => {
  const note = (content: string) => ({ role: 'system' as const, content })

  it('asks a question again that nothing came back for', () => {
    const thread = [user('how tall am i?'), coach('5 foot 10.'), user('and my weight?')]
    expect(resumePoint(thread)).toEqual(thread)
  })

  it('starts over from the question when only lookups and half an answer came', () => {
    const thread = [user('how were my calories?'), note('read your calories'), coach('Looking at the last')]
    expect(resumePoint(thread)).toEqual([thread[0]])
  })

  it('leaves alone a thread that filed or proposed something', () => {
    expect(resumePoint([user('file that'), note('filed #64 — set max weights')])).toBeNull()
    expect(
      resumePoint([
        user('drop a set'),
        { ...note('the coach wants to change your workout plan'), proposal: { changes: ['x'], status: 'pending' } },
      ]),
    ).toBeNull()
    // A proposal brought back after a reload is a note of what it was.
    expect(resumePoint([user('drop a set'), note('the coach wants to change your workout plan: x (not answered)')])).toBeNull()
  })

  it('leaves alone an answer that ended in an error, and a thread with no question', () => {
    expect(resumePoint([user('hi'), { ...coach('openai request failed'), error: true }])).toBeNull()
    expect(resumePoint([])).toBeNull()
  })
})

describe('a thread waiting on its answer', () => {
  const chat = { id: 'a', updatedAt: '2026-12-04T10:00:00Z', turns: [user('how tall am i?')] }

  it('is carried on with however long the app was away', () => {
    expect(threadToResume([chat], now)).toBeNull()
    expect(threadToResume([chat], now, 'a')?.id).toBe('a')
  })

  it('does not hold open some other thread', () => {
    expect(threadToResume([chat], now, 'b')).toBeNull()
  })
})

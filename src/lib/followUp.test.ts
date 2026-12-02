import { describe, expect, it } from 'vitest'
import { continuesThread, FOLLOW_UP_WINDOW_MS, readsAsReply, threadIsFresh } from './followUp'

const thread = [
  { role: 'user' as const, content: 'how is my cut going?' },
  { role: 'assistant' as const, content: "I don't have your body fat, but your weight is down 2 lb." },
]
const now = Date.parse('2026-11-28T18:05:00Z')

describe('readsAsReply', () => {
  it('takes the reply from the report', () => {
    expect(readsAsReply('wait you should have access to body fat % data')).toBe(true)
  })

  it.each([
    'but I logged it yesterday',
    'Actually make it 4 sets',
    'why?',
    'no, the other one',
    'what about pull day',
    'that seems low',
    'you do have my measurements',
    'ok thanks',
    'I meant the bench',
    'can you redo the second one you suggested',
  ])('takes %j as a reply', (text) => {
    expect(readsAsReply(text)).toBe(true)
  })

  it.each([
    'how much protein should I eat?',
    'add a set of curls to push day',
    'what should I do today',
    'file an issue: the rest timer skips',
    'butterfly stretch form tips',
    '',
  ])('takes %j as a new question', (text) => {
    expect(readsAsReply(text)).toBe(false)
  })
})

describe('continuesThread', () => {
  it('carries on a fresh answer', () => {
    expect(continuesThread('wait you should have access to body fat % data', thread, now - 60_000, now)).toBe(true)
  })

  it('starts over on a new question', () => {
    expect(continuesThread('how much protein should I eat?', thread, now - 60_000, now)).toBe(false)
  })

  it('starts over once the answer has gone stale', () => {
    expect(continuesThread('wait, why?', thread, now - FOLLOW_UP_WINDOW_MS - 1, now)).toBe(false)
    expect(continuesThread('wait, why?', thread, now - FOLLOW_UP_WINDOW_MS, now)).toBe(true)
  })

  it('needs an answer to reply to', () => {
    expect(continuesThread('wait, why?', [], now, now)).toBe(false)
    expect(continuesThread('wait, why?', [thread[0]], now, now)).toBe(false)
    expect(continuesThread('wait, why?', thread, null, now)).toBe(false)
  })
})

describe('threadIsFresh', () => {
  it('holds for the window and no longer', () => {
    expect(threadIsFresh(now, now)).toBe(true)
    expect(threadIsFresh(now - FOLLOW_UP_WINDOW_MS, now)).toBe(true)
    expect(threadIsFresh(now - FOLLOW_UP_WINDOW_MS - 1, now)).toBe(false)
    expect(threadIsFresh(null, now)).toBe(false)
    expect(threadIsFresh(now + 1000, now)).toBe(false)
  })
})

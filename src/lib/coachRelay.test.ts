import { describe, expect, it } from 'vitest'
import { RELAY_WAIT_MS, readNote, relayPending, relayRequest, relayTurns } from './coachRelay'
import type { RawMessage, Tool } from '../services/openai'

const messages: RawMessage[] = [
  { role: 'system', content: 'You are a coach.' },
  { role: 'user', content: 'how tall am i?' },
]
const tools: Tool[] = [
  { type: 'function', function: { name: 'get_data', description: 'read a log', parameters: { type: 'object', properties: {} } } },
]

describe('relayRequest', () => {
  it('parks a question for Claude in Anthropic’s own shape', () => {
    const parked = relayRequest({ openAiKey: 'sk-ant-x', aiProvider: 'anthropic' }, messages, tools)
    expect(parked?.wire).toBe('anthropic')
    expect(parked?.url).toBe('https://api.anthropic.com/v1/messages')
    expect(parked?.request).toMatchObject({ system: 'You are a coach.', messages: [{ role: 'user', content: 'how tall am i?' }] })
    expect(JSON.stringify(parked)).not.toContain('sk-ant-x')
  })

  it('parks one for an OpenAI-shaped service at its own address', () => {
    const parked = relayRequest({ openAiKey: 'sk-x', aiProvider: 'openrouter' }, messages, tools)
    expect(parked?.wire).toBe('openai')
    expect(parked?.url).toBe('https://openrouter.ai/api/v1/chat/completions')
    expect(parked?.request.messages).toEqual(messages)
  })

  it('parks nothing with no key, or for a service with no address', () => {
    expect(relayRequest({ openAiKey: ' ', aiProvider: 'anthropic' }, messages, tools)).toBeNull()
    expect(relayRequest({ openAiKey: 'k', aiProvider: 'custom', aiBaseUrl: '' }, messages, tools)).toBeNull()
  })
})

describe('relayTurns', () => {
  it('adds a note for each lookup and then the answer', () => {
    expect(relayTurns({ status: 'done', text: 'You ate 2650.', reads: [{ kind: 'stretch_log', from: '2026-11-01', to: '' }] })).toEqual([
      { role: 'system', content: 'read your stretch log, 2026-11-01 to today' },
      { role: 'assistant', content: 'You ate 2650.' },
    ])
    expect(readNote({ kind: 'calories' })).toBe('read your calories')
  })

  it('has nothing to add when the backend has no answer', () => {
    for (const status of ['error', 'needs_app', 'parked', 'none', 'running']) expect(relayTurns({ status })).toBeNull()
    expect(relayTurns({ status: 'done', text: '  ' })).toBeNull()
  })
})

describe('relayPending', () => {
  const at = Date.parse('2026-12-04T18:00:00Z')
  it('waits on a run for as long as the backend can work on it', () => {
    expect(relayPending('running', at, at + RELAY_WAIT_MS - 1)).toBe(true)
    expect(relayPending('running', at, at + RELAY_WAIT_MS)).toBe(false)
  })
  it('gives a go that has not landed a moment, and no longer', () => {
    expect(relayPending('parked', at, at + 5_000)).toBe(true)
    expect(relayPending('parked', at, at + 20_000)).toBe(false)
  })
  it('stops at an answer, an error, or a run that needs the app', () => {
    for (const status of ['done', 'error', 'needs_app']) expect(relayPending(status, at, at + 1)).toBe(false)
  })
})

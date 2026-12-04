import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { coachDataFromLines } from '../src/lib/coachData'

/** The backend with a sheet, a cache and a model that answers from a script of replies. */
function backend({ owner = true, replies = [] } = {}) {
  const rows = [['id', 'at', 'status', 'result']]
  const cache = new Map()
  const sent = []
  const sheet = {
    getDataRange: () => ({ getValues: () => rows }),
    getLastRow: () => rows.length,
    appendRow: (row) => rows.push(row),
    deleteRows: (from, n) => rows.splice(from - 1, n),
    getRange: (row) => ({ setValues: (v) => void (rows[row - 1] = v[0]) }),
  }
  const api = runInNewContext(
    readFileSync('SimpleBackend.gs', 'utf8') +
      `\nsheet = () => testSheet; ACCOUNT = { owner: ${owner}, name: '', id: '', prefix: '' };` +
      '({ parkCoachRun, goCoachRun, coachResult, coachDataAnswer });',
    {
      testSheet: sheet,
      SpreadsheetApp: { getActiveSpreadsheet: () => ({}) },
      ContentService: { createTextOutput: (text) => ({ text, setMimeType() { return this } }), MimeType: { JSON: 'json' } },
      CacheService: {
        getScriptCache: () => ({
          put: (k, v) => void cache.set(k, v),
          get: (k) => (cache.has(k) ? cache.get(k) : null),
          remove: (k) => void cache.delete(k),
        }),
      },
      UrlFetchApp: {
        fetch: (url, options) => {
          sent.push({ url, headers: options.headers, body: JSON.parse(options.payload) })
          const reply = replies.shift() ?? { code: 500, body: {} }
          return { getResponseCode: () => reply.code ?? 200, getContentText: () => JSON.stringify(reply.body) }
        },
      },
    },
  )
  return { api, rows, cache, sent }
}

const ID = 'run-0001-abcd'
const data = {
  calories: [
    { date: '2026-12-01', line: '2026-12-01: calories=2400' },
    { date: '2026-12-03', line: '2026-12-03: calories=2650' },
  ],
}
const park = (wire, extra = {}) => ({
  id: ID,
  wire,
  url: wire === 'anthropic' ? 'https://api.anthropic.com/v1/messages' : 'https://api.openai.com/v1/chat/completions',
  request: { model: 'm', messages: [{ role: 'user', content: 'how were my calories?' }] },
  data,
  ...extra,
})

describe('an answer finished while the phone is away', () => {
  it('holds a parked question without asking the model anything', () => {
    const b = backend()
    // Longer than one cache value, so it is held in pieces and comes back whole.
    const long = 'x'.repeat(70_000)
    expect(b.api.parkCoachRun(park('anthropic', { request: { model: 'm', system: long, messages: [] } }))).toEqual({ saved: 1 })
    expect(b.sent).toHaveLength(0)
    expect(b.api.coachResult(ID).status).toBe('parked')
    expect(b.cache.size).toBeGreaterThan(3)
  })

  it('answers Claude’s lookups from the parked logs and keeps the answer', () => {
    const b = backend({
      replies: [
        { body: { content: [{ type: 'thinking', thinking: '' }, { type: 'tool_use', id: 'tu_1', name: 'get_data', input: { kind: 'calories', from: '2026-12-02' } }] } },
        { body: { content: [{ type: 'text', text: 'You ate 2650 on the 3rd.' }] } },
      ],
    })
    b.api.parkCoachRun(park('anthropic'))
    expect(b.api.goCoachRun({ id: ID, key: 'sk-secret' }).status).toBe('done')
    expect(b.sent[0].headers['x-api-key']).toBe('sk-secret')
    // The reply goes back whole, thinking block and all, with the lookup answered.
    const second = b.sent[1].body.messages
    expect(second[1]).toEqual({ role: 'assistant', content: [{ type: 'thinking', thinking: '' }, { type: 'tool_use', id: 'tu_1', name: 'get_data', input: { kind: 'calories', from: '2026-12-02' } }] })
    expect(second[2].content[0]).toMatchObject({ type: 'tool_result', tool_use_id: 'tu_1' })
    expect(second[2].content[0].content).toContain('2026-12-03: calories=2650')
    expect(second[2].content[0].content).not.toContain('2026-12-01')
    const result = b.api.coachResult(ID)
    expect(result).toMatchObject({ status: 'done', text: 'You ate 2650 on the 3rd.', reads: [{ kind: 'calories', from: '2026-12-02', to: '' }] })
    // Nothing is left parked, and the key is nowhere it could be read back.
    expect(b.cache.size).toBe(0)
    expect(JSON.stringify(b.rows)).not.toContain('sk-secret')
  })

  it('does the same over OpenAI’s wire', () => {
    const call = { id: 'c1', type: 'function', function: { name: 'get_data', arguments: '{"kind":"calories"}' } }
    const b = backend({
      replies: [
        { body: { choices: [{ message: { content: null, tool_calls: [call] } }] } },
        { body: { choices: [{ message: { content: 'About 2500 a day.' } }] } },
      ],
    })
    b.api.parkCoachRun(park('openai'))
    b.api.goCoachRun({ id: ID, key: 'sk-secret' })
    expect(b.sent[0].headers.Authorization).toBe('Bearer sk-secret')
    expect(b.sent[1].body.messages[2]).toMatchObject({ role: 'tool', tool_call_id: 'c1' })
    expect(b.api.coachResult(ID)).toMatchObject({ status: 'done', text: 'About 2500 a day.' })
  })

  it('stops for the app when the model wants to change or file something', () => {
    const b = backend({ replies: [{ body: { content: [{ type: 'tool_use', id: 'tu_1', name: 'update_plan', input: {} }] } }] })
    b.api.parkCoachRun(park('anthropic'))
    expect(b.api.goCoachRun({ id: ID, key: 'k' }).status).toBe('needs_app')
    expect(b.sent).toHaveLength(1)
  })

  it('says so when the model refuses the request', () => {
    const b = backend({ replies: [{ code: 401, body: { error: 'bad key' } }] })
    b.api.parkCoachRun(park('anthropic'))
    b.api.goCoachRun({ id: ID, key: 'k' })
    expect(b.api.coachResult(ID)).toMatchObject({ status: 'error', message: 'the model answered 401' })
  })

  it('is the owner’s alone, and runs only what was parked', () => {
    const other = backend({ owner: false })
    expect(() => other.api.parkCoachRun(park('anthropic'))).toThrow('Owner only')
    expect(() => other.api.goCoachRun({ id: ID, key: 'k' })).toThrow('Owner only')
    expect(() => other.api.coachResult(ID)).toThrow('Owner only')
    const b = backend()
    expect(() => b.api.goCoachRun({ id: ID, key: 'k' })).toThrow('No such coach run')
    expect(() => b.api.parkCoachRun(park('anthropic', { url: 'http://10.0.0.1/' }))).toThrow('Bad coach url')
    expect(b.api.coachResult(ID).status).toBe('none')
  })

  it('lets the oldest runs go as new ones come', () => {
    const b = backend()
    for (let i = 0; i < 60; i++) {
      b.api.parkCoachRun({ ...park('anthropic'), id: `run-${String(i).padStart(8, '0')}` })
      b.api.goCoachRun({ id: `run-${String(i).padStart(8, '0')}`, key: 'k' })
    }
    expect(b.rows.length - 1).toBeLessThanOrEqual(40)
    expect(b.api.coachResult('run-00000059').status).toBe('error')
  })
})

// The backend answers a lookup in the app's own words: one answer, two places.
describe('a lookup answered by the backend', () => {
  const { api } = backend()
  const many = Array.from({ length: 400 }, (_, i) => {
    const date = new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10)
    return { date, line: `${date}: ` + 'calories=2400, protein=180, '.repeat(8) }
  })
  const cases = [
    {},
    { from: '2025-06-01' },
    { to: '2025-03-01' },
    { from: '2025-02-01', to: '2025-02-03' },
    { from: '2030-01-01' },
    { from: 'yesterday' },
  ]
  for (const range of cases) {
    it(`reads ${JSON.stringify(range)} as the app does`, () => {
      expect(api.coachDataAnswer({ calories: many }, { kind: 'calories', ...range })).toBe(coachDataFromLines('calories', range, many))
    })
  }

  it('names the kinds it has when asked for one it has not', () => {
    expect(api.coachDataAnswer({ calories: many, cardio: [] }, { kind: 'sleep' })).toBe('no such data: sleep. The kinds are calories, cardio.')
  })
})

/**
 * Minimal OpenAI Chat Completions client — for OpenAI, and for anything else
 * that speaks its wire (OpenRouter, a local server; see lib/aiProvider).
 *
 * The API key is supplied by the caller (stored on-device in Settings) and is
 * never logged or persisted here.
 */

import { chatCompletionsUrl } from '../lib/aiProvider'

export type ChatMessage = {
  role: 'system' | 'user' | 'assistant'
  content: string
}

const OPENAI_BASE = 'https://api.openai.com/v1'
const ENDPOINT = chatCompletionsUrl(OPENAI_BASE)
const DEFAULT_MODEL = 'gpt-4o-mini'

type ChatCompletionResponse = {
  choices?: { message?: { content?: string } }[]
}

type ErrorResponse = {
  error?: { message?: string }
}

/** Send a chat completion request and return the assistant's reply text. */
export async function chatComplete(
  apiKey: string,
  messages: ChatMessage[],
  model?: string,
): Promise<string> {
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ model: model ?? DEFAULT_MODEL, messages }),
  })

  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`
    try {
      const body = (await res.json()) as ErrorResponse
      if (body.error?.message) detail = body.error.message
    } catch {
      /* body not JSON — keep the status-based message */
    }
    throw new Error(`openai request failed: ${detail}`)
  }

  const data = (await res.json()) as ChatCompletionResponse
  const content = data.choices?.[0]?.message?.content
  if (typeof content !== 'string') {
    throw new Error('openai response did not include a message.')
  }
  return content
}

/* ---------------------------------------------------- function-calling API */

export type Tool = {
  type: 'function'
  function: { name: string; description: string; parameters: Record<string, unknown> }
}

export type RawToolCall = { id: string; type: 'function'; function: { name: string; arguments: string } }

export type RawMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: RawToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string }

export type AssistantTurn = {
  /** The raw assistant message to append back into the history for the next call. */
  message: RawMessage
  content: string | null
  toolCalls: { id: string; name: string; arguments: string }[]
}

/** Chat completion that may return tool calls (for letting the assistant edit the plan). */
export async function chatCompleteRaw(
  apiKey: string,
  messages: RawMessage[],
  opts?: {
    model?: string
    tools?: Tool[]
    /** Called with the reply so far as it arrives. Its presence asks for a stream. */
    onText?: (textSoFar: string) => void
    /** API root of an OpenAI-compatible service; OpenAI's own when unset. */
    baseUrl?: string
    /** Gives the request up when aborted. */
    signal?: AbortSignal
  },
): Promise<AssistantTurn> {
  const wantStream = typeof opts?.onText === 'function'
  // Two ways to reach a model:
  //   1. the dev server's /api/chat proxy, holding an Epic key server-side. This
  //      is the only way to an Epic key, and it is same-origin by definition —
  //      including from a phone, which reaches the coach by loading the dev
  //      server itself over Epic wifi rather than by calling out to it. A dev
  //      build takes it when no key of its own was typed.
  //   2. anywhere else — a key the user typed into Settings, sent straight to
  //      the service it belongs to.
  const viaProxy = import.meta.env.DEV && !apiKey.trim()
  const res = viaProxy
    ? await fetch('/api/chat', {
        method: 'POST',
        signal: opts?.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages,
          tools: opts?.tools,
          model: opts?.model,
          stream: wantStream,
        }),
      })
    : await fetch(opts?.baseUrl ? chatCompletionsUrl(opts.baseUrl) : ENDPOINT, {
        method: 'POST',
        signal: opts?.signal,
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: opts?.model ?? DEFAULT_MODEL,
          messages,
          ...(opts?.tools ? { tools: opts.tools, tool_choice: 'auto' } : {}),
          ...(wantStream ? { stream: true } : {}),
        }),
      })

  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`
    try {
      const body = (await res.json()) as ErrorResponse
      if (body.error?.message) detail = body.error.message
    } catch {
      /* keep status-based message */
    }
    throw new Error(`openai request failed: ${detail}`)
  }

  // Asking for a stream doesn't guarantee getting one — an error answer to a
  // streamed request comes back as whole JSON. Decide by what actually came back
  // rather than by what we asked for.
  if (wantStream && res.headers.get('content-type')?.includes('text/event-stream')) {
    return readStream(res, opts!.onText!)
  }

  const data = (await res.json()) as {
    choices?: { message?: { content?: string | null; tool_calls?: RawToolCall[] } }[]
  }
  const msg = data.choices?.[0]?.message ?? { content: '' }
  const toolCalls = (msg.tool_calls ?? []).map((tc) => ({
    id: tc.id,
    name: tc.function.name,
    arguments: tc.function.arguments,
  }))
  return {
    message: { role: 'assistant', content: msg.content ?? null, tool_calls: msg.tool_calls },
    content: msg.content ?? null,
    toolCalls,
  }
}

type StreamChunk = {
  choices?: {
    delta?: {
      content?: string | null
      tool_calls?: {
        index?: number
        id?: string
        function?: { name?: string; arguments?: string }
      }[]
    }
  }[]
}

/**
 * Read a server-sent-events completion, reporting the reply as it arrives.
 *
 * The wire format is the same whichever hop produced it — OpenAI directly, or
 * the dev proxy piping OpenAI through untouched — so this is the only place that
 * has to understand it. Tool calls arrive in fragments too: a name and id on the
 * first delta for an index, then the JSON arguments a few characters at a time,
 * so they're reassembled by index before being handed back.
 */
async function readStream(res: Response, onText: (textSoFar: string) => void): Promise<AssistantTurn> {
  const reader = res.body?.getReader()
  if (!reader) throw new Error('openai response did not include a stream.')

  const decoder = new TextDecoder()
  const partials: RawToolCall[] = []
  let buffer = ''
  let content = ''

  const consume = (data: string) => {
    if (data === '[DONE]') return
    const delta = (JSON.parse(data) as StreamChunk).choices?.[0]?.delta
    if (!delta) return
    if (delta.content) {
      content += delta.content
      onText(content)
    }
    for (const tc of delta.tool_calls ?? []) {
      const at = tc.index ?? 0
      const call = (partials[at] ??= { id: '', type: 'function', function: { name: '', arguments: '' } })
      if (tc.id) call.id = tc.id
      if (tc.function?.name) call.function.name += tc.function.name
      if (tc.function?.arguments) call.function.arguments += tc.function.arguments
    }
  }

  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    // Events are separated by a blank line and may split across chunks, so only
    // whole ones are handled here and the remainder waits for more bytes.
    buffer += decoder.decode(value, { stream: true }).replace(/\r/g, '')
    let end: number
    while ((end = buffer.indexOf('\n\n')) !== -1) {
      const event = buffer.slice(0, end)
      buffer = buffer.slice(end + 2)
      for (const line of event.split('\n')) {
        if (!line.startsWith('data:')) continue
        try {
          consume(line.slice(5).trim())
        } catch {
          /* a malformed chunk shouldn't lose the reply built up so far */
        }
      }
    }
  }

  const toolCalls = partials.filter(Boolean)
  return {
    message: {
      role: 'assistant',
      content: content || null,
      ...(toolCalls.length ? { tool_calls: toolCalls } : {}),
    },
    content: content || null,
    toolCalls: toolCalls.map((tc) => ({
      id: tc.id,
      name: tc.function.name,
      arguments: tc.function.arguments,
    })),
  }
}

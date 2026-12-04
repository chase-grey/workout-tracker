/**
 * The coach speaking to Anthropic directly from the browser.
 *
 * Same contract as chatCompleteRaw in ./openai — the OpenAI-shaped history in,
 * an AssistantTurn out, the reply reported as it streams — so the tool loop in
 * ChatTab doesn't know which it got. The translation both ways is in
 * lib/anthropicWire; this file is only the network call.
 *
 * The SDK is its own chunk rather than part of the app's first script, loaded
 * through lib/lazyChunks so a page a build behind still has it.
 * The key is the user's own, typed into Settings and held on this device, which
 * is what `dangerouslyAllowBrowser` is there to make you say out loud.
 */

import type { AssistantTurn, RawMessage, Tool } from './openai'
import {
  fromAnthropicReply,
  takesFallbacks,
  toAnthropicMessages,
  toAnthropicTools,
} from '../lib/anthropicWire'
import { loadChunk } from '../lib/lazyChunks'

// A reply ceiling, not a target: the coach answers in a few paragraphs, and
// every current model allows at least this much.
const MAX_TOKENS = 16000

export async function anthropicCompleteRaw(
  apiKey: string,
  messages: RawMessage[],
  opts: {
    model: string
    tools?: Tool[]
    /** Called with the reply so far as it arrives. Its presence asks for a stream. */
    onText?: (textSoFar: string) => void
    /** Gives the request up when aborted. */
    signal?: AbortSignal
  },
): Promise<AssistantTurn> {
  const { default: Anthropic } = await loadChunk('anthropic')
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true })

  const { system, messages: converted } = toAnthropicMessages(messages)
  const params = {
    model: opts.model,
    max_tokens: MAX_TOKENS,
    ...(system ? { system } : {}),
    messages: converted,
    ...(opts.tools?.length ? { tools: toAnthropicTools(opts.tools) } : {}),
    // A benign question the safety classifier flags by mistake is re-run on
    // another model server-side instead of coming back as a refusal.
    ...(takesFallbacks(opts.model)
      ? { betas: ['server-side-fallback-2026-07-01' as const], fallbacks: 'default' as const }
      : {}),
  }

  try {
    if (opts.onText) {
      const onText = opts.onText
      // The stream's own snapshot restarts at every text block, and a reply
      // can hold several with a tool call between them, so the running text
      // is kept here.
      let soFar = ''
      const stream = client.beta.messages.stream(params, { signal: opts.signal })
      stream.on('text', (delta) => {
        soFar += delta
        onText(soFar)
      })
      return fromAnthropicReply(await stream.finalMessage())
    }
    return fromAnthropicReply(await client.beta.messages.create(params, { signal: opts.signal }))
  } catch (e) {
    if (e instanceof Anthropic.APIError) {
      throw new Error(`anthropic request failed: ${e.status ?? ''} ${e.message}`.replace(/\s+/g, ' '))
    }
    throw e
  }
}

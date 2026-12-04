/**
 * Handing an answer to the backend when the phone is put away.
 *
 * Chase, 2026-12-04: "i want to be able to kick off a prompt then close my
 * phone or go do other things and come back to an answer". A page the phone
 * has frozen or thrown out cannot finish anything, so the one machine that is
 * always awake finishes it instead: the Apps Script backend (see "the coach,
 * while the phone is away" in SimpleBackend.gs).
 *
 * Each question is parked there as it is asked: the request as the model
 * would be sent it, and every log `get_data` may be asked for. Parking spends
 * nothing. Only if the app is put away before the answer has come is the
 * backend told to go, with the key for that one run; the app then collects
 * the answer when it is next on screen.
 *
 * Pure: what to park, and what a collected answer adds to the thread.
 */

import type { RawMessage, Tool } from '../services/openai'
import { baseUrlFor, chatCompletionsUrl, modelFor, providerOf, type ProviderSettings } from './aiProvider'
import { toAnthropicMessages, toAnthropicTools } from './anthropicWire'
import { READ_NOTE } from './coachThread'

/** Same ceiling a reply has when the app asks for it itself (services/anthropic). */
const MAX_TOKENS = 16000

/** How long the backend is given before the app stops waiting and asks again itself. */
export const RELAY_WAIT_MS = 7 * 60 * 1000

export type RelayRequest = { wire: 'anthropic' | 'openai'; url: string; request: Record<string, unknown> }

/**
 * The request to park for a question, or null when there is nowhere the
 * backend could send it: no key (a dev build's proxy), or a custom service
 * with no address. The backend itself refuses an address that is not https,
 * and a question it refused to park is simply never handed over.
 */
export function relayRequest(
  settings: ProviderSettings & { openAiKey: string },
  messages: RawMessage[],
  tools: Tool[],
): RelayRequest | null {
  if (!settings.openAiKey.trim()) return null
  const provider = providerOf(settings.aiProvider, settings.openAiKey)
  const model = modelFor(settings)
  if (provider.wire === 'anthropic') {
    const { system, messages: converted } = toAnthropicMessages(messages)
    return {
      wire: 'anthropic',
      url: 'https://api.anthropic.com/v1/messages',
      request: {
        model,
        max_tokens: MAX_TOKENS,
        ...(system ? { system } : {}),
        messages: converted,
        ...(tools.length ? { tools: toAnthropicTools(tools) } : {}),
      },
    }
  }
  const base = baseUrlFor(settings)
  const url = base ? chatCompletionsUrl(base) : ''
  if (!url) return null
  return {
    wire: 'openai',
    url,
    request: { model, messages, ...(tools.length ? { tools, tool_choice: 'auto' } : {}) },
  }
}

/** The app's note of one lookup, as it stands in the thread. */
export function readNote(read: { kind: string; from?: string; to?: string }): string {
  const what = String(read.kind).replace(/_/g, ' ')
  const span = read.from || read.to ? `, ${read.from || 'the start'} to ${read.to || 'today'}` : ''
  return `${READ_NOTE}${what}${span}`
}

type AddedTurn = { role: 'assistant' | 'system'; content: string }

/**
 * What a collected run adds to the thread: a note for each lookup and then
 * the answer. Null when the backend has no answer to give (it failed, the
 * run needed the app, it was never told to go), which means: ask again here.
 */
export function relayTurns(result: {
  status: string
  text?: string
  reads?: { kind: string; from?: string; to?: string }[]
}): AddedTurn[] | null {
  if (result.status !== 'done' || !result.text?.trim()) return null
  return [
    ...(result.reads ?? []).map((r) => ({ role: 'system' as const, content: readNote(r) })),
    { role: 'assistant' as const, content: result.text },
  ]
}

/** Whether the backend may still be working on a run it was handed at `at`. */
export function relayPending(status: string, at: number, now: number = Date.now()): boolean {
  // `parked` right after go is the go still on its way; give it a moment.
  if (status === 'parked' || status === 'none') return now - at < 15_000
  return status === 'running' && now - at < RELAY_WAIT_MS
}

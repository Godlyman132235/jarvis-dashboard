// Carries chat messages to the AI Assistant on this Mac, through the app's local helper (tauri/proxy/chat.mjs).
// Only inside the Mac app: the website and the phone have no helper.
import { apiBase } from '../lib/api'
import { PROTOCOL, readLine, type FromAssistant } from './protocol'

export const onMac = (): boolean => apiBase() !== ''

/** Longest line we read. A longer one is not one of our messages. */
const MAX_LINE = 1_000_000

export function post(message: Record<string, unknown>, signal?: AbortSignal): Promise<Response> {
  return fetch(`${apiBase()}/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ v: PROTOCOL, ...message }),
    signal,
  })
}

/** The lines of an answer as they come in. Empty ones only keep the connection open; a half line at the end is dropped. */
export async function* lines(res: Response): AsyncGenerator<string> {
  const reader = res.body!.getReader()
  const text = new TextDecoder()
  let rest = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return
      const parts = (rest + text.decode(value, { stream: true })).split('\n')
      rest = parts.pop()!
      for (const p of parts) if (p.trim()) yield p
      if (rest.length > MAX_LINE) yield rest // too long to be right: whoever reads it refuses it
    }
  } finally {
    void reader.cancel().catch(() => {})
  }
}

/** Send one message that gets one line back. null = no answer in time, or nobody there. */
export async function tell(message: Record<string, unknown>, ms = 4000): Promise<FromAssistant | 'version' | null> {
  const gone = new AbortController()
  const timer = setTimeout(() => gone.abort(), ms)
  try {
    for await (const line of lines(await post(message, gone.signal))) return readLine(line)
    return null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

// Discord webhook client (Phase 7). Plain code, no browser APIs (used by jobs/alerts.ts and,
// later, the reminders Worker). Rules from the discord-pings skill:
//  - allowed_mentions is ALWAYS sent: {parse: []}, so feed text can never ping anyone.
//    Only the 15% wake line asks for {parse: ['everyone']} (`wake: true`).
//  - content <= 2000, embeds <= 10, all embed text together <= 6000 characters.
//  - 429: wait retry_after, try again at most 3 times. 404: the webhook was deleted: stop and report.
//  - The webhook address is a password: it is never logged and never put in an error message.

export interface Embed {
  title?: string
  description?: string
  url?: string
  color?: number
  fields?: { name: string; value: string; inline?: boolean }[]
  footer?: { text: string }
  timestamp?: string
}

export interface WebhookMessage {
  content?: string
  embeds?: Embed[]
  /** silent (no notification): flags 4096 */
  silent?: boolean
}

export const LIMITS = { content: 2000, embeds: 10, title: 256, description: 4096, fieldName: 256, fieldValue: 1024, fields: 25, footer: 2048, total: 6000 }
export const MAX_RETRIES = 3

const WEBHOOK = /^https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/

/** True when `url` looks like a Discord webhook address (the value itself is never echoed). */
export const isWebhookUrl = (url: string | null | undefined): url is string => !!url && WEBHOOK.test(url.trim())

/** What to show in logs instead of the address. */
export const describeWebhook = (): string => 'webhook …***'

/** Remove anything that looks like a webhook address (or its token) from text. */
export function redact(text: string, url?: string | null): string {
  let out = text.replace(/https?:\/\/[^\s"']*discord(?:app)?\.com\/api\/webhooks\/[^\s"']*/gi, 'webhook …***')
  if (url) out = out.split(url).join('webhook …***')
  return out
}

const cut = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, Math.max(0, n - 1))}…`)

function embedChars(e: Embed): number {
  return (e.title?.length ?? 0) + (e.description?.length ?? 0) + (e.footer?.text.length ?? 0) + (e.fields ?? []).reduce((n, f) => n + f.name.length + f.value.length, 0)
}

export interface Built {
  body: { content?: string; embeds?: Embed[]; allowed_mentions: { parse: 'everyone'[] }; flags?: number }
  /** embeds that did not fit the 6000-character limit and were left out */
  dropped: number
}

/** Apply every Discord limit. Never throws; anything over a limit is cut, never sent over. */
export function buildBody(msg: WebhookMessage, o: { wake?: boolean } = {}): Built {
  const embeds: Embed[] = (msg.embeds ?? []).slice(0, LIMITS.embeds).map((e) => ({
    ...e,
    ...(e.title !== undefined ? { title: cut(e.title, LIMITS.title) } : {}),
    ...(e.description !== undefined ? { description: cut(e.description, LIMITS.description) } : {}),
    ...(e.footer ? { footer: { text: cut(e.footer.text, LIMITS.footer) } } : {}),
    ...(e.fields ? { fields: e.fields.slice(0, LIMITS.fields).map((f) => ({ ...f, name: cut(f.name, LIMITS.fieldName), value: cut(f.value, LIMITS.fieldValue) })) } : {}),
  }))
  let dropped = Math.max(0, (msg.embeds?.length ?? 0) - embeds.length)
  let total = embeds.reduce((n, e) => n + embedChars(e), 0)
  while (embeds.length && total > LIMITS.total) {
    total -= embedChars(embeds.pop()!)
    dropped++
  }
  const content = msg.content ? cut(msg.content, LIMITS.content) : undefined
  return {
    body: {
      ...(content ? { content } : {}),
      ...(embeds.length ? { embeds } : {}),
      allowed_mentions: { parse: o.wake ? ['everyone'] : [] },
      ...(msg.silent ? { flags: 4096 } : {}),
    },
    dropped,
  }
}

export type SendResult =
  | { ok: true; retries: number; dropped: number; /** with `wait`: the posted message's id */ id?: string }
  | { ok: false; status: number | null; dead: boolean; retries: number; error: string }

export interface SendOptions {
  /** the 15% wake line: the only place @everyone may notify */
  wake?: boolean
  fetch?: typeof fetch
  sleep?: (ms: number) => Promise<void>
  /** ask Discord to answer with the posted message (?wait=true), to learn its id */
  wait?: boolean
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** Seconds to wait after a 429: the JSON body's retry_after, else the Retry-After header, else 1. */
async function retryAfter(res: Response): Promise<number> {
  try {
    const j = (await res.clone().json()) as { retry_after?: number }
    if (typeof j.retry_after === 'number' && j.retry_after >= 0) return j.retry_after
  } catch {
    /* not JSON */
  }
  const h = Number(res.headers.get('Retry-After'))
  return Number.isFinite(h) && h > 0 ? h : 1
}

/** Post one message. Retries a 429 up to 3 times; a 404 means the webhook is gone (dead: true). */
export async function sendWebhook(url: string, msg: WebhookMessage, o: SendOptions = {}): Promise<SendResult> {
  if (!isWebhookUrl(url)) return { ok: false, status: null, dead: false, retries: 0, error: 'The Discord webhook address is missing or not a Discord webhook address.' }
  const f = o.fetch ?? fetch
  const sleep = o.sleep ?? wait
  const { body, dropped } = buildBody(msg, { wake: o.wake })
  if (!body.content && !body.embeds) return { ok: false, status: null, dead: false, retries: 0, error: 'Nothing to send (empty message).' }
  let retries = 0
  for (;;) {
    let res: Response
    try {
      res = await f(o.wait ? `${url.trim()}?wait=true` : url.trim(), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) })
    } catch (e) {
      return { ok: false, status: null, dead: false, retries, error: redact(`Discord could not be reached (${(e as Error).message || 'network error'}).`, url) }
    }
    if (res.ok) {
      if (!o.wait) return { ok: true, retries, dropped }
      let id: string | undefined
      try {
        const j = (await res.json()) as { id?: unknown }
        if (typeof j.id === 'string' && /^\d{5,25}$/.test(j.id)) id = j.id
      } catch {
        /* sent, but no id: the ping just can't be replied to */
      }
      return { ok: true, retries, dropped, ...(id ? { id } : {}) }
    }
    if (res.status === 404) return { ok: false, status: 404, dead: true, retries, error: 'Discord says this webhook no longer exists (404). Make a new webhook in Discord and save it as the secret again.' }
    if (res.status === 429 && retries < MAX_RETRIES) {
      const secs = await retryAfter(res)
      retries++
      await sleep(Math.min(Math.ceil(secs * 1000) + 100, 60_000))
      continue
    }
    return { ok: false, status: res.status, dead: false, retries, error: res.status === 429 ? 'Discord kept saying "slow down" (429) after 3 tries.' : `Discord refused the message (HTTP ${res.status}).` }
  }
}

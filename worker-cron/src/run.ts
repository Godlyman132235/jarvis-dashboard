// The reminders timer's logic (Phase 7d), free of Cloudflare types so tests can run it with a
// fake KV and a fake fetch. Budget on the free plan: 10 ms CPU, 50 subrequests per run:
//   1 GitHub read (reminders/queue.json)
//   + only when something is due: 1 read of todos/items.json (to-do pings) and/or habits/log.json
//     (habit pings), so a repeat never goes out for something already ticked in Jarvis
//   1 KV read of sent ids (only when something is due) + 1 KV write + 1 heartbeat write
//   1 Discord post (a 429 retry adds at most 3)
// Repeats ("repeat until done") come from the queue; they stop once the to-do or habit is ticked.
// Never logs or returns the webhook address or a token.
import { isWebhookUrl, redact, sendWebhook } from '../../app/src/lib/discord'
import { buildReminderMessage, dueItems, withoutDoneTodos, withoutTicked, QUEUE_PATH, type Queue } from '../../app/src/lib/remindersend'
import type { Todo } from '../../app/src/lib/todo'

export interface KvLike {
  get(key: string): Promise<string | null>
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>
}

export interface RunEnv {
  JARVIS_READ_TOKEN: string
  DISCORD_WEBHOOK_URL_2: string
  JARVIS_DATA_REPO: string
  REMINDERS_KV: KvLike
}

export const KV_SENT = 'sent'
export const KV_LAST_RUN = 'lastRun'
export const SENT_TTL_S = 3 * 24 * 3600
/** never handle more than this many in one run (keeps the subrequest and CPU budget) */
export const MAX_PER_RUN = 20

export interface RunResult {
  /** the queue was read (found or not yet written): the heartbeat was saved */
  alive: boolean
  sent: number
  /** something plain to show in the Worker logs; never a secret */
  note: string
}

export interface RunOptions {
  now?: number
  fetch?: typeof fetch
  sleep?: (ms: number) => Promise<void>
}

async function readRepoFile(env: RunEnv, path: string, f: typeof fetch): Promise<{ status: number; text: string | null }> {
  const res = await f(`https://api.github.com/repos/${env.JARVIS_DATA_REPO}/contents/${path}`, {
    headers: {
      Authorization: `Bearer ${env.JARVIS_READ_TOKEN}`,
      Accept: 'application/vnd.github.raw',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'jarvis-reminders-worker',
    },
    signal: AbortSignal.timeout(8000),
  })
  return { status: res.status, text: res.ok ? await res.text() : null }
}

const parse = <T>(s: string | null): T | null => {
  try {
    return s ? (JSON.parse(s) as T) : null
  } catch {
    return null
  }
}

export async function runReminders(env: RunEnv, o: RunOptions = {}): Promise<RunResult> {
  const now = o.now ?? Date.now()
  const f = o.fetch ?? fetch
  const kv = env.REMINDERS_KV

  // 1. the queue: one small file
  let queue: Queue | null = null
  try {
    const r = await readRepoFile(env, QUEUE_PATH, f)
    if (r.status === 404) {
      await kv.put(KV_LAST_RUN, new Date(now).toISOString())
      return { alive: true, sent: 0, note: 'no queue file yet' }
    }
    if (r.text === null) return { alive: false, sent: 0, note: `could not read the queue (GitHub ${r.status}); check JARVIS_READ_TOKEN` }
    queue = parse<Queue>(r.text)
  } catch (e) {
    return { alive: false, sent: 0, note: redact(`could not reach GitHub (${(e as Error).message})`) }
  }
  // the timer worked and the queue was read: save the heartbeat the app's health check reads
  await kv.put(KV_LAST_RUN, new Date(now).toISOString())
  if (!queue) return { alive: true, sent: 0, note: 'queue file is not valid JSON' }

  // 2. what is due (cheap check first: most runs stop here)
  const candidates = dueItems(queue, now).slice(0, MAX_PER_RUN)
  if (!candidates.length) return { alive: true, sent: 0, note: 'nothing due' }
  const sent = parse<Record<string, number>>(await kv.get(KV_SENT)) ?? {}
  const fresh = candidates.filter((i) => !sent[i.id])
  if (!fresh.length) return { alive: true, sent: 0, note: 'already sent' }

  // 3. never ping about something already ticked in Jarvis: re-read the to-dos / the habit log
  //    (a failed read keeps the queue's own list, which is right to within a few minutes)
  let items = fresh
  if (fresh.some((i) => i.kind === 'todo')) {
    try {
      const todos = parse<Todo[]>((await readRepoFile(env, 'todos/items.json', f)).text)
      if (Array.isArray(todos)) items = withoutDoneTodos(items, todos)
    } catch {
      /* keep the queue's list */
    }
  }
  if (items.some((i) => i.kind === 'habit')) {
    try {
      const log = parse<Record<string, string[]>>((await readRepoFile(env, 'habits/log.json', f)).text)
      if (log) items = withoutTicked(items, log)
    } catch {
      /* keep the queue's list */
    }
  }

  // 4. mark first (a second trigger at the same moment sees it), then send one bundled message
  const ids = fresh.map((i) => i.id)
  const keep = Object.fromEntries(Object.entries(sent).filter(([, t]) => now - t < SENT_TTL_S * 1000))
  const marked = { ...keep, ...Object.fromEntries(ids.map((id) => [id, now])) }
  await kv.put(KV_SENT, JSON.stringify(marked), { expirationTtl: SENT_TTL_S })
  const message = buildReminderMessage(items, now)
  if (!message) return { alive: true, sent: 0, note: 'nothing left to say (already ticked in Jarvis)' }
  const url = env.DISCORD_WEBHOOK_URL_2
  if (!isWebhookUrl(url)) {
    await kv.put(KV_SENT, JSON.stringify(keep), { expirationTtl: SENT_TTL_S })
    return { alive: true, sent: 0, note: 'DISCORD_WEBHOOK_URL_2 is missing or not a Discord webhook address' }
  }
  const res = await sendWebhook(url, message, { fetch: f, sleep: o.sleep })
  if (!res.ok) {
    // not delivered: forget the marks so the next run tries again (until the item expires)
    await kv.put(KV_SENT, JSON.stringify(keep), { expirationTtl: SENT_TTL_S })
    return { alive: true, sent: 0, note: redact(res.error, url) }
  }
  return { alive: true, sent: items.length, note: `sent ${items.length} reminder(s) in one message` }
}

/** What GET /health says: only the last-run time. */
export async function healthBody(kv: KvLike): Promise<{ lastRun: string | null }> {
  return { lastRun: (await kv.get(KV_LAST_RUN)) ?? null }
}

const JSON_HEADERS = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' }

/** The only page: GET /health, open to anyone, {"lastRun": ...}. No secrets, no reminders. */
export async function handleRequest(request: Request, kv: KvLike): Promise<Response> {
  const url = new URL(request.url)
  if (request.method === 'GET' && url.pathname === '/health') return new Response(JSON.stringify(await healthBody(kv)), { headers: JSON_HEADERS })
  return new Response('Not found', { status: 404 })
}

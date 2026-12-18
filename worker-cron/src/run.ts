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
  /** the friend's Dashboard (docs/friend-pings.md): his storage repo, a read-only key for it, his webhook.
   *  All three are Cloudflare secrets; with any missing his pass is skipped. */
  DASHBOARD_DATA_REPO?: string
  DASHBOARD_READ_TOKEN?: string
  DASHBOARD_DISCORD_WEBHOOK?: string
}

/** Whose reminders one pass sends: Sahaj's, or the friend's (own repo, key, webhook and sent list). */
interface Profile {
  repo: string
  token: string
  webhook: string | undefined
  /** the secret's name, for the note when it is missing */
  webhookName: string
  sentKey: string
  /** only Sahaj's pass saves the heartbeat the app's health check reads */
  heartbeat: boolean
}

export const KV_SENT = 'sent'
export const KV_DASHBOARD_SENT = 'dashboard:sent'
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

async function readRepoFile(p: Profile, path: string, f: typeof fetch): Promise<{ status: number; text: string | null }> {
  const res = await f(`https://api.github.com/repos/${p.repo}/contents/${path}`, {
    headers: {
      Authorization: `Bearer ${p.token}`,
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

/** Sahaj's reminders: reminders/queue.json in jarvis-data → Discord #reminders. */
export function runReminders(env: RunEnv, o: RunOptions = {}): Promise<RunResult> {
  return runPass(env.REMINDERS_KV, { repo: env.JARVIS_DATA_REPO, token: env.JARVIS_READ_TOKEN, webhook: env.DISCORD_WEBHOOK_URL_2, webhookName: 'DISCORD_WEBHOOK_URL_2', sentKey: KV_SENT, heartbeat: true }, o)
}

/** The friend's reminders: the queue his Dashboard writes into his own repo → his own Discord. Separate sent list. */
export function runFriendReminders(env: RunEnv, o: RunOptions = {}): Promise<RunResult> {
  const repo = env.DASHBOARD_DATA_REPO?.trim()
  const token = env.DASHBOARD_READ_TOKEN?.trim()
  if (!repo && !token && !env.DASHBOARD_DISCORD_WEBHOOK) return Promise.resolve({ alive: true, sent: 0, note: 'dashboard: not set up' })
  if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo) || !token)
    return Promise.resolve({ alive: false, sent: 0, note: 'dashboard: DASHBOARD_DATA_REPO (owner/name) or DASHBOARD_READ_TOKEN is missing or wrong' })
  return runPass(env.REMINDERS_KV, { repo, token, webhook: env.DASHBOARD_DISCORD_WEBHOOK, webhookName: 'DASHBOARD_DISCORD_WEBHOOK', sentKey: KV_DASHBOARD_SENT, heartbeat: false }, o)
}

async function runPass(kv: KvLike, p: Profile, o: RunOptions): Promise<RunResult> {
  const now = o.now ?? Date.now()
  const f = o.fetch ?? fetch
  const beat = () => (p.heartbeat ? kv.put(KV_LAST_RUN, new Date(now).toISOString()) : Promise.resolve())

  // 1. the queue: one small file
  let queue: Queue | null = null
  try {
    const r = await readRepoFile(p, QUEUE_PATH, f)
    if (r.status === 404) {
      await beat()
      return { alive: true, sent: 0, note: 'no queue file yet' }
    }
    if (r.text === null) return { alive: false, sent: 0, note: `could not read the queue (GitHub ${r.status}); check ${p.heartbeat ? 'JARVIS_READ_TOKEN' : 'DASHBOARD_READ_TOKEN'}` }
    queue = parse<Queue>(r.text)
  } catch (e) {
    // the key is hidden too, should an error ever repeat it
    return { alive: false, sent: 0, note: redact(`could not reach GitHub (${(e as Error).message})`).split(p.token).join('key …***') }
  }
  // the timer worked and the queue was read: save the heartbeat the app's health check reads
  await beat()
  if (!queue) return { alive: true, sent: 0, note: 'queue file is not valid JSON' }

  // 2. what is due (cheap check first: most runs stop here)
  const candidates = dueItems(queue, now).slice(0, MAX_PER_RUN)
  if (!candidates.length) return { alive: true, sent: 0, note: 'nothing due' }
  const sent = parse<Record<string, number>>(await kv.get(p.sentKey)) ?? {}
  const fresh = candidates.filter((i) => !sent[i.id])
  if (!fresh.length) return { alive: true, sent: 0, note: 'already sent' }

  // 3. never ping about something already ticked in Jarvis: re-read the to-dos / the habit log
  //    (a failed read keeps the queue's own list, which is right to within a few minutes)
  let items = fresh
  if (fresh.some((i) => i.kind === 'todo')) {
    try {
      const todos = parse<Todo[]>((await readRepoFile(p, 'todos/items.json', f)).text)
      if (Array.isArray(todos)) items = withoutDoneTodos(items, todos)
    } catch {
      /* keep the queue's list */
    }
  }
  if (items.some((i) => i.kind === 'habit')) {
    try {
      const log = parse<Record<string, string[]>>((await readRepoFile(p, 'habits/log.json', f)).text)
      if (log) items = withoutTicked(items, log)
    } catch {
      /* keep the queue's list */
    }
  }

  // 4. mark first (a second trigger at the same moment sees it), then send one bundled message
  const ids = fresh.map((i) => i.id)
  const keep = Object.fromEntries(Object.entries(sent).filter(([, t]) => now - t < SENT_TTL_S * 1000))
  const marked = { ...keep, ...Object.fromEntries(ids.map((id) => [id, now])) }
  await kv.put(p.sentKey, JSON.stringify(marked), { expirationTtl: SENT_TTL_S })
  const message = buildReminderMessage(items, now)
  if (!message) return { alive: true, sent: 0, note: 'nothing left to say (already ticked)' }
  const url = p.webhook
  if (!isWebhookUrl(url)) {
    await kv.put(p.sentKey, JSON.stringify(keep), { expirationTtl: SENT_TTL_S })
    return { alive: true, sent: 0, note: `${p.webhookName} is missing or not a Discord webhook address` }
  }
  const res = await sendWebhook(url, message, { fetch: f, sleep: o.sleep })
  if (!res.ok) {
    // not delivered: forget the marks so the next run tries again (until the item expires)
    await kv.put(p.sentKey, JSON.stringify(keep), { expirationTtl: SENT_TTL_S })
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

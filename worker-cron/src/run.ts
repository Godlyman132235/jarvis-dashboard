// The reminders timer's logic (Phase 7d), free of Cloudflare types so tests can run it with a
// fake KV and a fake fetch. Budget on the free plan: 10 ms CPU, 50 subrequests per run:
//   1 GitHub read (reminders/queue.json)   + 1 more only when the 18:00 habit message is due
//   1 KV read of sent ids (only when something is due) + 1 KV write + 1 heartbeat write
//   1 Discord post (a 429 retry adds at most 3)
// Part 3e, "reply done" (only when DISCORD_BOT_TOKEN and JARVIS_WRITE_TOKEN are set, and only while
// a to-do/habit ping is open, ≤ 48 h): 1 KV read of open pings, 1 Discord read of replies (+1 once
// to learn the channel from the webhook), and on a `done` reply 2 GitHub calls per file ticked
// (todos/items.json, habits/log.json) + 1 "✅ ticked" post. Worst case well under 25 subrequests.
// Never logs or returns the webhook address or a token.
import { cleanText } from '../../app/src/lib/alerts'
import { isWebhookUrl, redact, sendWebhook } from '../../app/src/lib/discord'
import { buildReminderMessage, dueItems, perthDate, withoutTicked, QUEUE_PATH, type Queue, type QueueItem } from '../../app/src/lib/remindersend'
import { habitKey, openItems, pickDone, tickHabits, tickTodos, todoKey, type OpenItem, type Picked } from '../../app/src/lib/reminderdone'
import type { Todo } from '../../app/src/lib/todo'

export interface KvLike {
  get(key: string): Promise<string | null>
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>
  delete(key: string): Promise<void>
}

export interface RunEnv {
  JARVIS_READ_TOKEN: string
  DISCORD_WEBHOOK_URL_2: string
  JARVIS_DATA_REPO: string
  REMINDERS_KV: KvLike
  /** "reply done" (optional): a read-only Discord bot, and a jarvis-data token that may write */
  DISCORD_BOT_TOKEN?: string
  JARVIS_WRITE_TOKEN?: string
  /** only this Discord user's replies count (optional; otherwise any person in the channel) */
  DISCORD_OWNER_ID?: string
}

export const KV_SENT = 'sent'
export const KV_LAST_RUN = 'lastRun'
/** message id -> what that ping can tick (OpenItem[]) */
export const KV_OPEN = 'open'
/** todoKey/habitKey -> when a done reply ticked it (stops repeats; never ticks twice) */
export const KV_ACKED = 'acked'
export const KV_CHANNEL = 'channel'
/** newest channel message already read for replies (so old replies are never re-read) */
export const KV_SEEN = 'seen'
/** why `done` replies can't be read right now ({since, note}); gone once a read works again */
export const KV_REPLY_PROBLEM = 'replyProblem'
/** at most this many pages of 100 channel messages per run */
export const MAX_PAGES = 3
export const OPEN_TTL_MS = 48 * 3600_000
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

  // 2a. "reply done": tick what Sahaj replied done to (never stops the reminders if it fails)
  const replies = canReply(env)
  let acked: Record<string, number> = {}
  let doneNote = ''
  let replyProblem: string | null = null
  if (replies) {
    let problem: string | null | undefined
    try {
      const r = await checkReplies(env, now, f, o.sleep)
      acked = r.acked
      doneNote = r.note
      problem = r.problem
    } catch (e) {
      doneNote = redact(`done replies skipped (${(e as Error).message})`, env.DISCORD_WEBHOOK_URL_2)
      problem = doneNote
    }
    // never silent again: one warning in #reminders, and the app's Status shows it until it works
    replyProblem = await noteReplyProblem(env, problem, now, f, o.sleep)
  }

  // 2. what is due (cheap check first: most runs stop here)
  const candidates = withoutAcked(dueItems(queue, now), acked).slice(0, MAX_PER_RUN)
  const tail = doneNote ? `; ${doneNote}` : ''
  if (!candidates.length) return { alive: true, sent: 0, note: `nothing due${tail}` }
  const sent = parse<Record<string, number>>(await kv.get(KV_SENT)) ?? {}
  const fresh = candidates.filter((i) => !sent[i.id])
  if (!fresh.length) return { alive: true, sent: 0, note: `already sent${tail}` }

  // 3. the 18:00 habit message lists only habits still unticked: re-read the log just for that
  let items = fresh
  if (fresh.some((i) => i.kind === 'habit')) {
    try {
      const r = await readRepoFile(env, 'habits/log.json', f)
      const log = parse<Record<string, string[]>>(r.text)
      if (log) items = withoutTicked(fresh, log) // a failed read keeps the queue's own list
    } catch {
      /* the list from the queue is still right to within a few minutes */
    }
  }

  // 4. mark first (a second trigger at the same moment sees it), then send one bundled message
  const ids = fresh.map((i) => i.id)
  const keep = Object.fromEntries(Object.entries(sent).filter(([, t]) => now - t < SENT_TTL_S * 1000))
  const marked = { ...keep, ...Object.fromEntries(ids.map((id) => [id, now])) }
  await kv.put(KV_SENT, JSON.stringify(marked), { expirationTtl: SENT_TTL_S })
  const message = buildReminderMessage(items, now, { replies: replies && !replyProblem }) // no "reply done" hint while replies can't be read
  if (!message) return { alive: true, sent: 0, note: 'nothing left to say (habits already ticked)' }
  const url = env.DISCORD_WEBHOOK_URL_2
  if (!isWebhookUrl(url)) {
    await kv.put(KV_SENT, JSON.stringify(keep), { expirationTtl: SENT_TTL_S })
    return { alive: true, sent: 0, note: 'DISCORD_WEBHOOK_URL_2 is missing or not a Discord webhook address' }
  }
  const tickable = replies ? openItems(items) : []
  const res = await sendWebhook(url, message, { fetch: f, sleep: o.sleep, wait: tickable.length > 0 })
  if (!res.ok) {
    // not delivered: forget the marks so the next run tries again (until the item expires)
    await kv.put(KV_SENT, JSON.stringify(keep), { expirationTtl: SENT_TTL_S })
    return { alive: true, sent: 0, note: redact(res.error, url) }
  }
  if (tickable.length && res.id) {
    // remember what this ping can tick, so a `done` reply under it works (≤ 48 h)
    const open = pruneOpen(parse<OpenMap>(await kv.get(KV_OPEN)) ?? {}, now)
    open[res.id] = { t: now, items: tickable }
    await kv.put(KV_OPEN, JSON.stringify(open), { expirationTtl: OPEN_TTL_MS / 1000 })
  }
  return { alive: true, sent: items.length, note: `sent ${items.length} reminder(s) in one message${tail}` }
}

// ---------- "reply done" (Part 3e) ----------

type OpenMap = Record<string, { t: number; items: OpenItem[] }>

const canReply = (env: RunEnv) => !!env.DISCORD_BOT_TOKEN?.trim() && !!env.JARVIS_WRITE_TOKEN?.trim()

const pruneOpen = (open: OpenMap, now: number): OpenMap =>
  Object.fromEntries(Object.entries(open).filter(([id, e]) => /^\d{5,25}$/.test(id) && now - e.t < OPEN_TTL_MS && e.items?.length))

/** Leave out what a done reply already ticked: to-dos by occurrence, habits one by one. */
export function withoutAcked(items: QueueItem[], acked: Record<string, number>): QueueItem[] {
  if (!Object.keys(acked).length) return items
  return items
    .filter((i) => !(i.kind === 'todo' && i.ref && i.due && acked[todoKey(i.ref, i.due)]))
    .map((i) => (i.kind === 'habit' && i.date ? { ...i, habits: (i.habits ?? []).filter((h) => !acked[habitKey(i.date!, h.id)]) } : i))
    .filter((i) => i.kind !== 'habit' || (i.habits ?? []).length > 0)
}

interface DiscordMessage {
  id: string
  content?: string
  author?: { id?: string; bot?: boolean }
  webhook_id?: string
  message_reference?: { message_id?: string }
}

const DISCORD_API = 'https://discord.com/api/v10'

/** The channel the #reminders webhook posts into (asked once from the webhook itself, then kept). */
async function channelId(env: RunEnv, f: typeof fetch): Promise<string | null> {
  const kept = await env.REMINDERS_KV.get(KV_CHANNEL)
  if (kept && /^\d{5,25}$/.test(kept)) return kept
  const res = await f(env.DISCORD_WEBHOOK_URL_2.trim(), { signal: AbortSignal.timeout(8000) })
  if (!res.ok) return null
  const id = ((await res.json()) as { channel_id?: unknown }).channel_id
  if (typeof id !== 'string' || !/^\d{5,25}$/.test(id)) return null
  await env.REMINDERS_KV.put(KV_CHANNEL, id)
  return id
}

const b64decode = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), (c) => c.charCodeAt(0)))
const b64encode = (s: string) => {
  const bytes = new TextEncoder().encode(s)
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

/** Read-change-write one JSON file in jarvis-data, only if nobody changed it in between (sha). */
async function rewriteJson<T>(env: RunEnv, path: string, f: typeof fetch, change: (cur: T | null) => { next: T; message: string } | null): Promise<'written' | 'unchanged' | 'clash' | 'failed'> {
  const url = `https://api.github.com/repos/${env.JARVIS_DATA_REPO}/contents/${path}`
  const headers = { Authorization: `Bearer ${env.JARVIS_WRITE_TOKEN}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'jarvis-reminders-worker' }
  const got = await f(url, { headers, signal: AbortSignal.timeout(8000) })
  if (!got.ok && got.status !== 404) return 'failed'
  const file = got.ok ? ((await got.json()) as { sha?: string; content?: string }) : null
  const cur = file?.content ? parse<T>(b64decode(file.content)) : null
  if (file && !cur) return 'failed' // never overwrite a file we could not read
  const c = change(cur)
  if (!c) return 'unchanged'
  const put = await f(url, {
    method: 'PUT',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: c.message, content: b64encode(JSON.stringify(c.next, null, 2) + '\n'), ...(file?.sha ? { sha: file.sha } : {}) }),
    signal: AbortSignal.timeout(8000),
  })
  if (put.ok) return 'written'
  return put.status === 409 || put.status === 422 ? 'clash' : 'failed'
}

/**
 * Look for `done` replies under open pings, tick what they name in jarvis-data, say so in one
 * line, and return every key ticked so far (the caller leaves those out of what it sends).
 */
async function checkReplies(env: RunEnv, now: number, f: typeof fetch, sleep?: (ms: number) => Promise<void>): Promise<{ acked: Record<string, number>; note: string; problem?: string | null }> {
  const kv = env.REMINDERS_KV
  const acked = Object.fromEntries(Object.entries(parse<Record<string, number>>(await kv.get(KV_ACKED)) ?? {}).filter(([, t]) => now - t < SENT_TTL_S * 1000))
  const stored = parse<OpenMap>(await kv.get(KV_OPEN)) ?? {}
  const open = pruneOpen(stored, now)
  const ids = Object.keys(open)
  if (!ids.length) {
    if (Object.keys(stored).length) await kv.put(KV_OPEN, '{}', { expirationTtl: OPEN_TTL_MS / 1000 })
    return { acked, note: '' }
  }
  const channel = await channelId(env, f)
  if (!channel) return { acked, note: 'done replies: could not find the #reminders channel', problem: 'Could not find the #reminders channel from its webhook.' }
  const big = (x: string) => BigInt(x)
  const max = (a: string, b: string) => (big(a) > big(b) ? a : b)
  const oldest = ids.reduce((a, b) => (big(a) < big(b) ? a : b))
  const seenBefore = await kv.get(KV_SEEN)
  let after = seenBefore && /^\d{5,25}$/.test(seenBefore) ? max(oldest, seenBefore) : oldest
  // read forward from there, a page of 100 at a time (only new messages after the first run)
  const messages: DiscordMessage[] = []
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await f(`${DISCORD_API}/channels/${channel}/messages?after=${after}&limit=100`, {
      headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN!.trim()}`, 'User-Agent': 'DiscordBot (https://discord.com, 1)' },
      signal: AbortSignal.timeout(8000),
    })
    if (!res.ok) {
      // the channel is learned once from the webhook: if the webhook was re-made in another channel,
      // that old id would be refused forever, so forget it and learn it again next run
      if (res.status === 403 || res.status === 404) await kv.delete(KV_CHANNEL)
      const problem = await discordProblem(res)
      return { acked, note: `done replies: ${problem}`, problem }
    }
    const got = ((await res.json()) as DiscordMessage[]).filter((m) => typeof m?.id === 'string' && /^\d{5,25}$/.test(m.id))
    messages.push(...got)
    if (got.length < 100) break
    after = got.reduce((a, m) => max(a, m.id), after)
  }
  messages.sort((a, b) => (big(a.id) < big(b.id) ? -1 : 1)) // oldest first, so the order matches what he did
  const newest = messages.reduce((a, m) => max(a, m.id), after)
  const saveSeen = async () => {
    if (newest !== seenBefore) await kv.put(KV_SEEN, newest, { expirationTtl: OPEN_TTL_MS / 1000 })
  }
  const owner = env.DISCORD_OWNER_ID?.trim()

  // which replies say done, and to what
  const picked: Picked = { todos: [], habits: [] }
  const answered = new Set<string>()
  for (const m of messages) {
    const to = m.message_reference?.message_id
    if (!to || !open[to] || m.webhook_id || m.author?.bot) continue
    if (owner && m.author?.id !== owner) continue
    const p = pickDone(String(m.content ?? ''), open[to].items)
    if (!p) continue
    answered.add(to)
    for (const t of p.todos) if (!acked[todoKey(t.ref, t.due)] && !picked.todos.some((x) => x.ref === t.ref)) picked.todos.push(t)
    for (const h of p.habits) if (!acked[habitKey(h.date, h.id)] && !picked.habits.some((x) => x.date === h.date && x.id === h.id)) picked.habits.push(h)
  }
  if (!answered.size) {
    await saveSeen()
    return { acked, note: '', problem: null }
  }
  const ackedBefore = JSON.stringify(acked)

  // tick in jarvis-data; a clash or failure leaves the ping open so the next run tries again
  const ticked: string[] = []
  let ok = true
  if (picked.todos.length) {
    let names: string[] = []
    const r = await rewriteJson<Todo[]>(env, 'todos/items.json', f, (cur) => {
      const t = tickTodos(cur ?? [], picked.todos, new Date(now).toISOString(), perthDate(now))
      names = t.ticked
      return names.length ? { next: t.todos, message: `reminders: done reply ticks ${names.length} to-do(s)` } : null
    })
    if (r === 'written' || r === 'unchanged') {
      ticked.push(...names)
      for (const t of picked.todos) acked[todoKey(t.ref, t.due)] = now
    } else ok = false
  }
  if (picked.habits.length) {
    let names: string[] = []
    const r = await rewriteJson<Record<string, string[]>>(env, 'habits/log.json', f, (cur) => {
      const t = tickHabits(cur ?? {}, picked.habits)
      names = t.ticked
      return names.length ? { next: t.log, message: `reminders: done reply ticks ${names.length} habit(s)` } : null
    })
    if (r === 'written' || r === 'unchanged') {
      ticked.push(...names)
      for (const h of picked.habits) acked[habitKey(h.date, h.id)] = now
    } else ok = false
  }
  // KV writes only when something changed (the free plan allows 1,000 a day)
  if (JSON.stringify(acked) !== ackedBefore) await kv.put(KV_ACKED, JSON.stringify(acked), { expirationTtl: SENT_TTL_S })
  // replies already handled are not read again; after a failed write they are, next run
  if (ok) await saveSeen()

  // a ping is closed once everything in it is ticked; partly ticked pings stay open for the rest
  const done = (i: OpenItem) => (i.kind === 'todo' ? !!acked[todoKey(i.ref!, i.due!)] : (i.habits ?? []).every((h) => acked[habitKey(i.date!, h.id)]))
  const left: OpenMap = {}
  for (const [id, e] of Object.entries(open)) {
    const items = e.items.filter((i) => !done(i))
    if (items.length) left[id] = { ...e, items }
  }
  if (JSON.stringify(left) !== JSON.stringify(stored)) await kv.put(KV_OPEN, JSON.stringify(left), { expirationTtl: OPEN_TTL_MS / 1000 })

  if (ticked.length) {
    const line = ticked.length === 1 ? `✅ ${cleanName(ticked[0])} ticked.` : `✅ Ticked: ${ticked.map(cleanName).join(', ')}.`
    await sendWebhook(env.DISCORD_WEBHOOK_URL_2, { content: line }, { fetch: f, sleep })
  }
  return { acked, note: ok ? `done replies ticked ${ticked.length}` : 'done replies: jarvis-data changed or refused the write; trying again next run', problem: null }
}

/** Discord's refusal in plain words (its JSON error code says which permission is missing). */
async function discordProblem(res: Response): Promise<string> {
  let code: number | undefined
  try {
    const j = (await res.json()) as { code?: unknown }
    if (typeof j.code === 'number') code = j.code
  } catch {
    /* not JSON */
  }
  if (res.status === 401) return 'Discord said 401: the bot token is wrong or was reset. Redo steps 3 and 6 of docs/reminders-setup.md.'
  if (res.status === 403 && code === 50013) return 'Discord said 403 (Missing Permissions): give the Jarvis reminders bot "Read Message History" in #reminders.'
  if (res.status === 403) return `Discord said 403${code === 50001 ? ' (Missing Access)' : ''}: the Jarvis reminders bot can't see #reminders. In Discord: #reminders → Edit Channel → Permissions → add the bot with View Channel + Read Message History (or invite it to the server first).`
  return `Discord said ${res.status}; trying again next run.`
}

interface ReplyProblem {
  since: string
  note: string
}

/**
 * Remember whether `done` replies can be read. undefined = not checked this run (no open ping):
 * keep what we knew. A new problem posts one warning line in #reminders; a read that works clears it.
 * KV writes only on change. Returns the problem still standing, or null.
 */
async function noteReplyProblem(env: RunEnv, problem: string | null | undefined, now: number, f: typeof fetch, sleep?: (ms: number) => Promise<void>): Promise<string | null> {
  const kv = env.REMINDERS_KV
  const stored = parse<ReplyProblem>(await kv.get(KV_REPLY_PROBLEM))
  if (problem === undefined) return stored?.note ?? null
  if (problem === null) {
    if (stored) await kv.delete(KV_REPLY_PROBLEM)
    return null
  }
  const note = redact(problem, env.DISCORD_WEBHOOK_URL_2).slice(0, 300)
  if (stored?.note === note) return note
  await kv.put(KV_REPLY_PROBLEM, JSON.stringify({ since: stored?.since ?? new Date(now).toISOString(), note }))
  if (!stored) {
    await sendWebhook(env.DISCORD_WEBHOOK_URL_2, { content: `⚠️ Jarvis can't read replies here, so replying done won't tick anything yet. ${note}` }, { fetch: f, sleep })
  }
  return note
}

const cleanName = (s: string) => cleanText(s, 60) || 'Untitled'

/** What GET /health says: the last-run time, and (only while it is broken) why `done` replies can't be read. */
export async function healthBody(kv: KvLike): Promise<{ lastRun: string | null; doneReplies?: ReplyProblem }> {
  const lastRun = (await kv.get(KV_LAST_RUN)) ?? null
  const problem = parse<ReplyProblem>(await kv.get(KV_REPLY_PROBLEM))
  return problem?.note ? { lastRun, doneReplies: { since: problem.since, note: problem.note } } : { lastRun }
}

const JSON_HEADERS = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' }

/** The only page: GET /health, open to anyone, {"lastRun": ...} (+ doneReplies while broken). No secrets, no reminders. */
export async function handleRequest(request: Request, kv: KvLike): Promise<Response> {
  const url = new URL(request.url)
  if (request.method === 'GET' && url.pathname === '/health') return new Response(JSON.stringify(await healthBody(kv)), { headers: JSON_HEADERS })
  return new Response('Not found', { status: 404 })
}

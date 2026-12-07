// The reminders timer (worker-cron/): fake GitHub, fake Discord, fake KV. No live calls, no real secrets.
import { describe, expect, it } from 'vitest'
import { handleRequest, healthBody, KV_LAST_RUN, KV_SENT, runReminders, SENT_TTL_S, type KvLike, type RunEnv } from '../../worker-cron/src/run'
import { planReminders } from '../../app/src/lib/reminders'
import type { Queue } from '../../app/src/lib/remindersend'

const WEBHOOK = 'https://discord.com/api/webhooks/123456789012345678/SECRETtoken_abc-123'
const TOKEN = 'github_pat_READONLYsecret'
const P = (date: string, hm: string) => new Date(`${date}T${hm}:00+08:00`).getTime()
const OLD = '2026-11-01T00:00:00.000Z'

class FakeKv implements KvLike {
  data = new Map<string, string>()
  ttl = new Map<string, number | undefined>()
  ops: string[] = []
  async get(k: string) {
    this.ops.push(`get ${k}`)
    return this.data.get(k) ?? null
  }
  async put(k: string, v: string, o?: { expirationTtl?: number }) {
    this.ops.push(`put ${k}`)
    this.data.set(k, v)
    this.ttl.set(k, o?.expirationTtl)
  }
  async delete(k: string) {
    this.ops.push(`delete ${k}`)
    this.data.delete(k)
  }
}

function setup(queue: Queue | null, extra: { log?: Record<string, string[]>; discordStatus?: number; github?: number } = {}) {
  const kv = new FakeKv()
  const calls: { url: string; auth?: string | null }[] = []
  const posts: { body: { content: string; allowed_mentions: { parse: string[] } } }[] = []
  let discordStatus = extra.discordStatus ?? 204
  const f = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url)
    calls.push({ url: u, auth: new Headers(init?.headers).get('Authorization') })
    if (u.includes('api.github.com')) {
      if (extra.github) return new Response('x', { status: extra.github })
      if (u.endsWith('/reminders/queue.json')) return queue ? new Response(JSON.stringify(queue)) : new Response('{}', { status: 404 })
      if (u.endsWith('/habits/log.json')) return extra.log ? new Response(JSON.stringify(extra.log)) : new Response('{}', { status: 404 })
      return new Response('{}', { status: 404 })
    }
    posts.push({ body: JSON.parse(String(init?.body)) })
    return new Response(discordStatus === 204 ? null : JSON.stringify({ retry_after: 0.01 }), { status: discordStatus })
  }) as unknown as typeof fetch
  const env: RunEnv = { JARVIS_READ_TOKEN: TOKEN, DISCORD_WEBHOOK_URL_2: WEBHOOK, JARVIS_DATA_REPO: 'me/jarvis-data', REMINDERS_KV: kv }
  return { kv, calls, posts, env, f, setStatus: (n: number) => (discordStatus = n) }
}

const block = { id: 'b1', title: 'Study', category: 'Study', start: '2026-12-01T16:00:00+08:00', end: '2026-12-01T17:00:00+08:00', source: 'app' as const, updated: OLD }
const queueAt = (now: number, p: Partial<Parameters<typeof planReminders>[0]> = {}) => planReminders({ blocks: [block], todos: [], habits: [], habitLog: {}, now, ...p })
const sleep = async () => {}

describe('what the timer does each run', () => {
  it('sends a due block reminder as ONE message with safe mentions; reads only the queue file', async () => {
    const now = P('2026-12-01', '15:56')
    const { env, f, calls, posts, kv } = setup(queueAt(P('2026-12-01', '15:00')))
    const r = await runReminders(env, { now, fetch: f, sleep })
    expect(r).toMatchObject({ alive: true, sent: 1 })
    expect(posts).toHaveLength(1)
    expect(posts[0].body.allowed_mentions).toEqual({ parse: [] })
    expect(posts[0].body.content).toContain('Study starts at 16:00 (in 4 min)')
    // CPU-light: one GitHub read of the small queue, never blocks.json / todos / history
    expect(calls.filter((c) => c.url.includes('api.github.com')).map((c) => c.url)).toEqual(['https://api.github.com/repos/me/jarvis-data/contents/reminders/queue.json'])
    expect(calls[0].auth).toBe(`Bearer ${TOKEN}`)
    expect(kv.data.get(KV_LAST_RUN)).toBe(new Date(now).toISOString())
    expect(kv.ttl.get(KV_SENT)).toBe(SENT_TTL_S)
    expect(SENT_TTL_S).toBe(3 * 24 * 3600)
  })

  it('a double trigger (same minute, or the next run) never sends the same reminder twice', async () => {
    const { env, f, posts } = setup(queueAt(P('2026-12-01', '15:00')))
    await runReminders(env, { now: P('2026-12-01', '15:55'), fetch: f, sleep })
    await runReminders(env, { now: P('2026-12-01', '15:55'), fetch: f, sleep })
    await runReminders(env, { now: P('2026-12-01', '15:58'), fetch: f, sleep })
    expect(posts).toHaveLength(1)
    // a queue rebuilt by the app in between has the same ids, so it is still not sent again
    const { env: env2, f: f2, posts: posts2, kv } = setup(queueAt(P('2026-12-01', '15:30')))
    await runReminders(env2, { now: P('2026-12-01', '15:56'), fetch: f2, sleep })
    expect(Object.keys(JSON.parse(kv.data.get(KV_SENT)!))).toEqual([`block|b1|${block.start}`])
    expect(posts2).toHaveLength(1)
  })

  it('nothing due: one GitHub read, a heartbeat, and no KV read of sent ids', async () => {
    const { env, f, posts, kv, calls } = setup(queueAt(P('2026-12-01', '15:00')))
    const r = await runReminders(env, { now: P('2026-12-01', '15:10'), fetch: f, sleep })
    expect(r).toMatchObject({ alive: true, sent: 0, note: 'nothing due' })
    expect(posts).toHaveLength(0)
    expect(calls).toHaveLength(1)
    expect(kv.ops).toEqual([`put ${KV_LAST_RUN}`])
  })

  it('does not send anything older than 30 minutes, but does send a held reminder later', async () => {
    const todo = { id: 't1', title: 'Essay', desc: null, due: '2026-12-01', dueTime: '23:00', priority: 2 as const, categories: [], labels: [], section: null, repeat: null, subtasks: [], done: false, doneAt: null, created: OLD, updated: OLD }
    const held = planReminders({ blocks: [], todos: [todo], habits: [], habitLog: {}, now: P('2026-12-01', '20:00') }) // held to 07:45
    expect(held.items[0].was).toBe('23:00')
    const a = setup(held)
    await runReminders(a.env, { now: P('2026-12-02', '07:44'), fetch: a.f, sleep })
    expect(a.posts).toHaveLength(0)
    await runReminders(a.env, { now: P('2026-12-02', '09:30'), fetch: a.f, sleep }) // timer was down; still within the held window
    expect(a.posts[0].body.content).toContain('⏰ Essay, not done yet (was due 23:00)')
    const late = setup(queueAt(P('2026-12-01', '15:00'), { blocks: [], todos: [{ ...todo, dueTime: '10:00' }] }))
    await runReminders(late.env, { now: P('2026-12-01', '10:31'), fetch: late.f, sleep })
    expect(late.posts).toHaveLength(0)
  })

  it('18:00 habit message: re-reads habits/log.json and lists only habits still unticked', async () => {
    const habits = [{ id: 'h1', name: 'Read', days: [0, 1, 2, 3, 4, 5, 6], remindAt: '18:00', created: OLD }, { id: 'h2', name: 'Gym', days: [0, 1, 2, 3, 4, 5, 6], remindAt: '18:00', created: OLD }]
    const q = planReminders({ blocks: [], todos: [], habits, habitLog: {}, now: P('2026-12-01', '09:00') })
    const a = setup(q, { log: { '2026-12-01': ['h1'] } })
    await runReminders(a.env, { now: P('2026-12-01', '18:00'), fetch: a.f, sleep })
    expect(a.posts).toHaveLength(1)
    expect(a.posts[0].body.content).toContain('⏰ Habits not ticked yet: Gym')
    expect(a.posts[0].body.content).not.toContain('Read')
    expect(a.calls.filter((c) => c.url.includes('api.github.com')).map((c) => c.url.split('/contents/')[1])).toEqual(['reminders/queue.json', 'habits/log.json'])
    // everything ticked since the queue was built: no message, and not asked again
    const b = setup(q, { log: { '2026-12-01': ['h1', 'h2'] } })
    const r = await runReminders(b.env, { now: P('2026-12-01', '18:00'), fetch: b.f, sleep })
    expect(b.posts).toHaveLength(0)
    expect(r.note).toMatch(/already ticked/)
    await runReminders(b.env, { now: P('2026-12-01', '18:05'), fetch: b.f, sleep })
    expect(b.calls.filter((c) => c.url.endsWith('habits/log.json'))).toHaveLength(1)
    // log unreadable: the queue's own list is used
    const c = setup(q)
    await runReminders(c.env, { now: P('2026-12-01', '18:00'), fetch: c.f, sleep })
    expect(c.posts[0].body.content).toContain('Read, Gym')
  })

  it('snooze: nothing due before snoozeUntil is sent, even though it is "due"', async () => {
    const q = { ...queueAt(P('2026-12-01', '15:00')), snoozeUntil: new Date(P('2026-12-01', '17:00')).toISOString() }
    const a = setup(q)
    await runReminders(a.env, { now: P('2026-12-01', '15:56'), fetch: a.f, sleep })
    expect(a.posts).toHaveLength(0)
  })

  it('a failed Discord post is retried by the next run (not marked as sent); a bad webhook is reported without the address', async () => {
    const a = setup(queueAt(P('2026-12-01', '15:00')), { discordStatus: 500 })
    const r1 = await runReminders(a.env, { now: P('2026-12-01', '15:56'), fetch: a.f, sleep })
    expect(r1.sent).toBe(0)
    expect(JSON.parse(a.kv.data.get(KV_SENT)!)).toEqual({})
    a.setStatus(204)
    const r2 = await runReminders(a.env, { now: P('2026-12-01', '15:57'), fetch: a.f, sleep })
    expect(r2.sent).toBe(1)
    const dead = setup(queueAt(P('2026-12-01', '15:00')), { discordStatus: 404 })
    const r3 = await runReminders(dead.env, { now: P('2026-12-01', '15:56'), fetch: dead.f, sleep })
    expect(JSON.stringify(r3)).not.toContain('SECRETtoken')
    expect(r3.note).toMatch(/no longer exists/)
    const bad = setup(queueAt(P('2026-12-01', '15:00')))
    bad.env.DISCORD_WEBHOOK_URL_2 = 'not a webhook'
    expect((await runReminders(bad.env, { now: P('2026-12-01', '15:56'), fetch: bad.f, sleep })).note).toMatch(/missing or not a Discord webhook/)
  })

  it('429 waits and retries inside the one Discord call budget', async () => {
    const a = setup(queueAt(P('2026-12-01', '15:00')))
    let n = 0
    const slow = (async (u: string | URL, i?: RequestInit) => (String(u).includes('discord') && n++ === 0 ? new Response(JSON.stringify({ retry_after: 0.01 }), { status: 429 }) : a.f(u, i))) as unknown as typeof fetch
    const r = await runReminders(a.env, { now: P('2026-12-01', '15:56'), fetch: slow, sleep })
    expect(r.sent).toBe(1)
  })

  it('subrequests stay far under 50 per run', async () => {
    const habits = Array.from({ length: 5 }, (_, i) => ({ id: `h${i}`, name: `Habit ${i}`, days: [0, 1, 2, 3, 4, 5, 6], remindAt: '18:00', created: OLD }))
    const blocks = Array.from({ length: 30 }, (_, i) => ({ ...block, id: `b${i}`, start: '2026-12-01T18:05:00+08:00', end: '2026-12-01T19:00:00+08:00' }))
    const a = setup(planReminders({ blocks, todos: [], habits, habitLog: {}, now: P('2026-12-01', '17:00') }), { log: {} })
    await runReminders(a.env, { now: P('2026-12-01', '18:00'), fetch: a.f, sleep })
    expect(a.calls.length + a.kv.ops.length).toBeLessThan(15)
  })
})

describe('heartbeat and /health', () => {
  it('no queue file yet counts as alive; a refused token does not (so the app warns)', async () => {
    const a = setup(null)
    expect(await runReminders(a.env, { now: 1000, fetch: a.f, sleep })).toMatchObject({ alive: true, note: 'no queue file yet' })
    expect(a.kv.data.get(KV_LAST_RUN)).toBeTruthy()
    const b = setup(queueAt(P('2026-12-01', '15:00')), { github: 401 })
    const r = await runReminders(b.env, { now: 1000, fetch: b.f, sleep })
    expect(r.alive).toBe(false)
    expect(r.note).toMatch(/JARVIS_READ_TOKEN/)
    expect(b.kv.data.has(KV_LAST_RUN)).toBe(false)
    expect(JSON.stringify(r)).not.toContain(TOKEN)
  })
  it('GET /health answers only {lastRun}; every other path is 404', async () => {
    const kv = new FakeKv()
    await kv.put(KV_LAST_RUN, '2026-12-01T07:55:00.000Z')
    await kv.put(KV_SENT, JSON.stringify({ secretish: 1 }))
    const res = await handleRequest(new Request('https://jarvis-reminders.x.workers.dev/health'), kv)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ lastRun: '2026-12-01T07:55:00.000Z' })
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*')
    expect((await handleRequest(new Request('https://x.workers.dev/'), kv)).status).toBe(404)
    expect((await handleRequest(new Request('https://x.workers.dev/health', { method: 'POST' }), kv)).status).toBe(404)
    expect(await (await handleRequest(new Request('https://x.workers.dev/health'), new FakeKv())).json()).toEqual({ lastRun: null })
  })
})

// ---------- Part 3e: repeat until a "done" reply ----------
describe('reply done', () => {
  const BOT = 'BOTsecret.token'
  const WRITE = 'github_pat_WRITEsecret'
  const laundry = { id: 't1', title: 'Laundry', desc: null, due: '2026-12-01', dueTime: null, priority: 4 as const, categories: [], labels: [], section: null, repeat: null, subtasks: [], done: false, doneAt: null, created: OLD, updated: OLD, remind: { time: '17:00', every: 30 as const } }
  const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64')

  function world(o: { owner?: string; putStatus?: number; channel?: { status: number; code?: number } } = {}) {
    const kv = new FakeKv()
    const files: Record<string, string> = { 'todos/items.json': JSON.stringify([laundry]), 'habits/log.json': '{}' }
    let queue: Queue = planReminders({ blocks: [], todos: [laundry], habits: [], habitLog: {}, now: P('2026-12-01', '16:00') })
    const replies: { id: string; content: string; author: { id: string; bot?: boolean }; webhook_id?: string; message_reference?: { message_id: string } }[] = []
    const posts: { url: string; content: string; mentions: unknown }[] = []
    const puts: string[] = []
    const reads: string[] = []
    const calls: { url: string; auth: string | null; method: string }[] = []
    let msgId = 1_000_000
    const f = (async (url: string | URL, init?: RequestInit) => {
      const u = String(url)
      const method = init?.method ?? 'GET'
      calls.push({ url: u, auth: new Headers(init?.headers).get('Authorization'), method })
      if (u.includes('api.github.com')) {
        const path = u.split('/contents/')[1]
        if (path === 'reminders/queue.json') return new Response(JSON.stringify(queue))
        if (method === 'PUT') {
          if (o.putStatus) return new Response('{}', { status: o.putStatus })
          const body = JSON.parse(String(init?.body))
          files[path] = Buffer.from(body.content, 'base64').toString('utf8')
          puts.push(path)
          return new Response('{}', { status: 200 })
        }
        if (init && new Headers(init.headers).get('Accept') === 'application/vnd.github.raw') return files[path] ? new Response(files[path]) : new Response('{}', { status: 404 })
        return files[path] ? new Response(JSON.stringify({ sha: 'abc', content: b64(files[path]) })) : new Response('{}', { status: 404 })
      }
      if (u.includes('/channels/')) {
        if (o.channel && o.channel.status !== 200) return new Response(JSON.stringify({ message: 'nope', code: o.channel.code ?? 0 }), { status: o.channel.status })
        // like Discord: up to `limit` messages after `after`, newest first
        const q = new URL(u).searchParams
        const after = BigInt(q.get('after') ?? '0')
        const page = replies.filter((m) => BigInt(m.id) > after).slice(0, Number(q.get('limit') ?? 50))
        reads.push(u)
        return new Response(JSON.stringify(page.reverse()))
      }
      if (method === 'GET' && u.startsWith(WEBHOOK)) return new Response(JSON.stringify({ channel_id: '555555555555' }))
      const body = JSON.parse(String(init?.body))
      posts.push({ url: u, content: body.content, mentions: body.allowed_mentions })
      return new Response(JSON.stringify({ id: String(++msgId) }), { status: 200 })
    }) as unknown as typeof fetch
    const env: RunEnv = { JARVIS_READ_TOKEN: TOKEN, DISCORD_WEBHOOK_URL_2: WEBHOOK, JARVIS_DATA_REPO: 'me/jarvis-data', REMINDERS_KV: kv, DISCORD_BOT_TOKEN: BOT, JARVIS_WRITE_TOKEN: WRITE, ...(o.owner ? { DISCORD_OWNER_ID: o.owner } : {}) }
    const run = (hm: string) => runReminders(env, { now: P('2026-12-01', hm), fetch: f, sleep })
    const reply = (content: string, to: string, author: { id: string; bot?: boolean } = { id: '42' }, extra = {}) => replies.push({ id: String(++msgId), content, author, message_reference: { message_id: to }, ...extra })
    return { kv, files, posts, puts, reads, calls, run, reply, env, o, setQueue: (q: Queue) => (queue = q), lastPingId: () => String(msgId), filler: (n: number) => { for (let k = 0; k < n; k++) replies.push({ id: String(++msgId), content: 'chat', author: { id: '42' } }) } }
  }

  it('bot locked out of #reminders (403): one warning in Discord, no "reply done" hint, shown on /health, cleared once fixed', async () => {
    const w = world({ channel: { status: 403, code: 50001 } })
    await w.run('17:00') // the ping (hint on: nothing known to be wrong yet)
    const r = await w.run('17:05')
    expect(r.note).toContain("can't see #reminders")
    const warn = w.posts.filter((p) => p.content.startsWith('⚠️'))
    expect(warn).toHaveLength(1)
    expect(warn[0].content).toContain('Edit Channel → Permissions')
    expect(warn[0].content).not.toContain(BOT)
    expect(warn[0].mentions).toEqual({ parse: [] })
    await w.run('17:10')
    expect(w.posts.filter((p) => p.content.startsWith('⚠️'))).toHaveLength(1) // said once, not every 5 minutes
    await w.run('17:30') // the repeat: no hint while replies can't be read
    const repeat = w.posts.find((p) => p.content.includes('still not done'))!
    expect(repeat.content).not.toContain('Reply **done**')
    const h = await healthBody(w.kv)
    expect(h.doneReplies?.note).toContain('(Missing Access)')
    expect(h.doneReplies?.since).toBe(new Date(P('2026-12-01', '17:05')).toISOString())
    expect(w.kv.data.has('channel')).toBe(false) // relearned from the webhook next run (it may have moved)
    // Sahaj fixes the permission: the next read works, the problem is gone, the hint is back
    w.o.channel = { status: 200 }
    await w.run('17:35')
    expect(await healthBody(w.kv)).toEqual({ lastRun: new Date(P('2026-12-01', '17:35')).toISOString() })
    await w.run('18:00')
    expect(w.posts.at(-1)!.content).toContain('Reply **done** to tick it.')
  })

  it('missing Read Message History (403, code 50013) and a reset token (401) get their own plain fix', async () => {
    const a = world({ channel: { status: 403, code: 50013 } })
    await a.run('17:00')
    expect((await a.run('17:05')).note).toContain('Read Message History')
    const b = world({ channel: { status: 401 } })
    await b.run('17:00')
    expect((await b.run('17:05')).note).toContain('bot token is wrong or was reset')
  })

  it('pings at 17:00 with the reply hint, asks Discord for the message id and remembers it', async () => {
    const w = world()
    expect(await w.run('17:00')).toMatchObject({ sent: 1 })
    expect(w.posts[0].url).toBe(`${WEBHOOK}?wait=true`)
    expect(w.posts[0].content).toContain('⏰ Laundry, not done yet (due today)')
    expect(w.posts[0].content).toContain('Reply **done** to tick it.')
    expect(w.posts[0].mentions).toEqual({ parse: [] })
    expect(Object.keys(JSON.parse(w.kv.data.get('open')!))).toEqual([w.lastPingId()])
  })

  it('repeats at 17:30; a "done" reply ticks it in todos/items.json, says so, and no more repeats come', async () => {
    const w = world()
    await w.run('17:00')
    const first = w.lastPingId()
    await w.run('17:30')
    expect(w.posts[1].content).toContain('still not done (reminder 2)')
    w.reply('Done!', first) // a reply to the first ping still counts
    await w.run('17:35')
    expect(w.puts).toEqual(['todos/items.json'])
    expect(JSON.parse(w.files['todos/items.json'])[0]).toMatchObject({ done: true })
    expect(w.posts[2].content).toBe('✅ Laundry ticked.')
    // the GitHub write used the write token; the bot token went only to Discord
    expect(w.calls.filter((c) => c.method === 'PUT').every((c) => c.auth === 'Bearer github_pat_WRITEsecret')).toBe(true)
    expect(w.calls.filter((c) => c.auth === `Bot ${BOT}`).every((c) => c.url.startsWith('https://discord.com/api/v10/channels/'))).toBe(true)
    // the app has not replanned yet, so the queue still has 18:00: the timer leaves it out anyway
    const before = w.posts.length
    await w.run('18:00')
    await w.run('18:30')
    expect(w.posts.length).toBe(before)
    // a second "done" under another ping never ticks twice
    w.reply('done', first)
    await w.run('18:35')
    expect(w.puts).toEqual(['todos/items.json'])
  })

  it('ignores other text, bots, webhooks and (with an owner set) other people', async () => {
    const w = world({ owner: '42' })
    await w.run('17:00')
    const ping = w.lastPingId()
    w.reply('ok will do', ping)
    w.reply('done', ping, { id: '7', bot: true })
    w.reply('done', ping, { id: '8' }, { webhook_id: '9' })
    w.reply('done', ping, { id: '99' }) // a stranger
    await w.run('17:05')
    expect(w.puts).toEqual([])
    w.reply('done', ping, { id: '42' })
    await w.run('17:10')
    expect(w.puts).toEqual(['todos/items.json'])
  })

  it('a write clash keeps the ping open and tries again next run (repeats still stop)', async () => {
    const w = world({ putStatus: 409 })
    await w.run('17:00')
    w.reply('done', w.lastPingId())
    const r = await w.run('17:05')
    expect(r.note).toContain('trying again next run')
    expect(Object.keys(JSON.parse(w.kv.data.get('open')!))).toHaveLength(1)
  })

  it('habit ping: "done read" ticks only Read in habits/log.json', async () => {
    const w = world()
    const habits = [
      { id: 'h1', name: 'Read', days: [0, 1, 2, 3, 4, 5, 6], remindAt: '17:00', created: OLD },
      { id: 'h2', name: 'Gym', days: [0, 1, 2, 3, 4, 5, 6], remindAt: '17:00', created: OLD },
    ]
    w.setQueue(planReminders({ blocks: [], todos: [], habits, habitLog: {}, now: P('2026-12-01', '16:00') }))
    await w.run('17:00')
    expect(w.posts[0].content).toContain('tick them all')
    w.reply('done read', w.lastPingId())
    await w.run('17:05')
    expect(JSON.parse(w.files['habits/log.json'])).toEqual({ '2026-12-01': ['h1'] })
    expect(w.posts.at(-1)!.content).toBe('✅ Read ticked.')
  })

  it('without the bot set up nothing changes: no hint, no wait, no Discord reads', async () => {
    const w = world()
    delete w.env.DISCORD_BOT_TOKEN
    await w.run('17:00')
    expect(w.posts[0].url).toBe(WEBHOOK)
    expect(w.posts[0].content).not.toContain('Reply')
    expect(w.calls.some((c) => c.url.includes('/channels/'))).toBe(false)
  })

  it('a partly ticked ping does not re-read or re-write anything on later runs (KV writes stay low)', async () => {
    const w = world()
    const habits = [
      { id: 'h1', name: 'Read', days: [0, 1, 2, 3, 4, 5, 6], remindAt: '17:00', created: OLD },
      { id: 'h2', name: 'Gym', days: [0, 1, 2, 3, 4, 5, 6], remindAt: '17:00', created: OLD },
    ]
    w.setQueue(planReminders({ blocks: [], todos: [], habits, habitLog: {}, now: P('2026-12-01', '16:00') }))
    await w.run('17:00')
    w.reply('done read', w.lastPingId())
    await w.run('17:05')
    const puts = () => w.kv.ops.filter((o) => o.startsWith('put ') && o !== 'put lastRun').length
    const before = puts()
    for (const hm of ['17:10', '17:15', '17:20', '17:25']) await w.run(hm)
    expect(puts()).toBe(before) // Gym still open, but nothing new: no KV writes
    expect(w.puts).toEqual(['habits/log.json']) // and no second GitHub write
  })

  it('reads past 100 messages: a done reply after lots of chat is still seen', async () => {
    const w = world()
    await w.run('17:00')
    const ping = w.lastPingId()
    w.filler(150)
    w.reply('done', ping)
    await w.run('17:05')
    expect(w.reads.length).toBe(2) // two pages
    expect(w.puts).toEqual(['todos/items.json'])
    expect(w.kv.data.get('seen')).toBe(String(BigInt(ping) + 151n)) // next time it starts after what it already read
    await w.run('17:10')
    expect(w.reads.length).toBe(2) // nothing open any more: no Discord reads at all
  })
})

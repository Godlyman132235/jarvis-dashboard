// The reminders timer (worker-cron/): fake GitHub, fake Discord, fake KV. No live calls, no real secrets.
import { describe, expect, it } from 'vitest'
import { handleRequest, KV_LAST_RUN, KV_SENT, runReminders, SENT_TTL_S, type KvLike, type RunEnv } from '../../worker-cron/src/run'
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

// The news timer (worker-cron/src/news.ts): which Perth slot is due, and starting GitHub's news job once per
// slot. Fake KV, fake GitHub (fetch). No live calls, no real secrets.
import { describe, expect, it } from 'vitest'
import { dueSlot, KV_NEWS, NEWS_SLOTS, startNews, type NewsEnv } from '../../worker-cron/src/news'
import type { KvLike } from '../../worker-cron/src/run'

const TOKEN = 'github_pat_ACTIONSsecret_123'
const REPO = 'me/jarvis-dashboard'
const DISPATCH = `https://api.github.com/repos/${REPO}/actions/workflows/news.yml/dispatches`
const MIN = 60_000
/** A Perth wall-clock time (UTC+8, no daylight saving) as a timestamp. */
const P = (date: string, hm: string) => new Date(`${date}T${hm}:00+08:00`).getTime()
const DAY = '2026-12-16'
const SLOTS = ['06:50', '09:00', '11:00', '13:20', '15:00', '17:00', '19:00', '21:00', '22:50']

class FakeKv implements KvLike {
  data = new Map<string, string>()
  ops: string[] = []
  async get(k: string) {
    this.ops.push(`get ${k}`)
    return this.data.get(k) ?? null
  }
  async put(k: string, v: string) {
    this.ops.push(`put ${k}`)
    this.data.set(k, v)
  }
}

type Call = { url: string; method?: string; headers: Headers; body: unknown }
/** A fake GitHub: each call gets the next scripted answer (a status, or an Error to throw); then it says 204. */
function setup(answers: (number | Error)[] = []) {
  const kv = new FakeKv()
  const calls: Call[] = []
  const queue = [...answers]
  const f = (async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: String(url), method: init?.method, headers: new Headers(init?.headers), body: init?.body ? JSON.parse(String(init.body)) : undefined })
    const next = queue.shift() ?? 204
    if (next instanceof Error) throw next
    return new Response(next === 204 ? null : 'nope', { status: next })
  }) as unknown as typeof fetch
  const env: NewsEnv = { JARVIS_ACTIONS_TOKEN: TOKEN, JARVIS_APP_REPO: REPO, REMINDERS_KV: kv }
  const run = (now: number) => startNews(env, { now, fetch: f })
  return { kv, calls, env, run }
}

describe('the slots', () => {
  it('are nine a day, in Perth time, in order', () => {
    expect([...NEWS_SLOTS]).toEqual(SLOTS)
  })
})

describe('dueSlot', () => {
  for (const s of SLOTS) {
    it(`${s}: due at its start and for 19 minutes, not at 20, not just before`, () => {
      const at = P(DAY, s)
      const name = `${DAY} ${s}`
      expect(dueSlot(at)).toBe(name)
      expect(dueSlot(at + 5 * MIN)).toBe(name)
      expect(dueSlot(at + 19 * MIN)).toBe(name)
      expect(dueSlot(at + 19 * MIN + 59_000)).toBe(name) // still the 19th minute
      expect(dueSlot(at + 20 * MIN)).toBeNull()
      expect(dueSlot(at + 30 * MIN)).toBeNull()
      expect(dueSlot(at - 1)).toBeNull() // a millisecond before
      expect(dueSlot(at - MIN)).toBeNull()
      expect(dueSlot(at - 10 * MIN)).toBeNull()
    })
  }

  it('is null between slots, at Perth midnight and in the small hours', () => {
    for (const hm of ['00:00', '03:00', '06:49', '07:10', '08:30', '12:00', '13:45', '23:10', '23:59']) expect(dueSlot(P(DAY, hm))).toBeNull()
  })

  it('06:50 Perth is 22:50 UTC the day before, and is still that Perth day’s slot', () => {
    expect(new Date(P(DAY, '06:50')).toISOString()).toBe('2026-12-15T22:50:00.000Z') // the premise
    expect(dueSlot(Date.parse('2026-12-15T22:50:00Z'))).toBe(`${DAY} 06:50`)
    expect(dueSlot(Date.parse('2026-12-15T23:09:00Z'))).toBe(`${DAY} 06:50`)
    expect(dueSlot(Date.parse('2026-12-15T23:10:00Z'))).toBeNull()
    expect(dueSlot(Date.parse('2026-12-15T22:49:00Z'))).toBeNull()
  })

  it('names the slot by the Perth date, not the UTC date', () => {
    // 22:50 Perth on the 16th is 14:50 UTC the same day; 09:00 Perth is 01:00 UTC
    expect(dueSlot(Date.parse('2026-12-16T14:50:00Z'))).toBe(`${DAY} 22:50`)
    expect(dueSlot(Date.parse('2026-12-16T01:00:00Z'))).toBe(`${DAY} 09:00`)
    // 16:00 UTC is already midnight on the 17th in Perth: no slot
    expect(dueSlot(Date.parse('2026-12-16T16:00:00Z'))).toBeNull()
    // the next Perth day's first slot is 22:50 UTC on the 16th
    expect(dueSlot(Date.parse('2026-12-16T22:50:00Z'))).toBe('2026-12-17 06:50')
  })

  it('the same slot on another day is a different slot name', () => {
    expect(dueSlot(P('2026-12-16', '13:20'))).not.toBe(dueSlot(P('2026-12-17', '13:20')))
  })
})

describe('startNews: one start per slot', () => {
  it('sends exactly one POST to the news.yml dispatches address with ref main and the bearer token', async () => {
    const s = setup()
    const r = await s.run(P(DAY, '06:50'))
    expect(r.started).toBe(true)
    expect(r.note).toContain(`${DAY} 06:50`)
    expect(s.calls).toHaveLength(1)
    expect(s.calls[0].url).toBe(DISPATCH)
    expect(s.calls[0].method).toBe('POST')
    expect(s.calls[0].body).toEqual({ ref: 'main' })
    expect(s.calls[0].headers.get('Authorization')).toBe(`Bearer ${TOKEN}`)
    expect(s.kv.data.get(KV_NEWS)).toBe(`${DAY} 06:50`)
  })

  it('goes to the repo named in the settings', async () => {
    const s = setup()
    s.env.JARVIS_APP_REPO = 'someone-else/other-repo'
    await s.run(P(DAY, '09:00'))
    expect(s.calls[0].url).toBe('https://api.github.com/repos/someone-else/other-repo/actions/workflows/news.yml/dispatches')
  })

  it('starts at every slot, once each', async () => {
    const s = setup()
    for (const slot of SLOTS) {
      const r = await s.run(P(DAY, slot))
      expect(r.started).toBe(true)
      expect(r.note).toContain(`${DAY} ${slot}`)
    }
    expect(s.calls).toHaveLength(SLOTS.length)
  })

  it('only once per slot: the runs five, ten and fifteen minutes later do not start it again', async () => {
    const s = setup()
    expect((await s.run(P(DAY, '11:00'))).started).toBe(true)
    for (const min of [5, 10, 15, 19]) {
      const r = await s.run(P(DAY, '11:00') + min * MIN)
      expect(r.started).toBe(false)
      expect(r.note).toMatch(/already/)
    }
    expect(s.calls).toHaveLength(1)
  })

  it('runs again for the next slot, and for the same slot the next day', async () => {
    const s = setup()
    await s.run(P(DAY, '11:00'))
    await s.run(P(DAY, '11:05'))
    expect(s.calls).toHaveLength(1)
    expect((await s.run(P(DAY, '13:20'))).started).toBe(true)
    expect(s.calls).toHaveLength(2)
    await s.run(P(DAY, '13:25'))
    expect(s.calls).toHaveLength(2)
    expect((await s.run(P('2026-12-17', '13:20'))).started).toBe(true)
    expect(s.calls).toHaveLength(3)
  })

  it('does nothing outside a slot: no call to GitHub, nothing written', async () => {
    const s = setup()
    for (const hm of ['00:00', '06:49', '07:10', '08:00', '12:00', '23:30']) {
      const r = await s.run(P(DAY, hm))
      expect(r).toMatchObject({ started: false })
      expect(r.note).toMatch(/no news slot/)
    }
    expect(s.calls).toHaveLength(0)
    expect(s.kv.ops.filter((op) => op.startsWith('put'))).toEqual([])
  })

  it('does nothing 20 minutes after a slot started, even if it never succeeded', async () => {
    const s = setup([500, 500, 500, 500])
    await s.run(P(DAY, '15:00'))
    await s.run(P(DAY, '15:15'))
    expect(s.calls).toHaveLength(2)
    const late = await s.run(P(DAY, '15:20'))
    expect(late.started).toBe(false)
    expect(s.calls).toHaveLength(2)
    expect(s.kv.data.has(KV_NEWS)).toBe(false)
  })
})

describe('startNews: without a token', () => {
  for (const [name, token] of [['missing', undefined], ['empty', '']] as const) {
    it(`a ${name} token means no call and nothing marked done`, async () => {
      const s = setup()
      s.env.JARVIS_ACTIONS_TOKEN = token
      const r = await s.run(P(DAY, '06:50'))
      expect(r.started).toBe(false)
      expect(r.note).toMatch(/JARVIS_ACTIONS_TOKEN/)
      expect(s.calls).toHaveLength(0)
      expect(s.kv.data.size).toBe(0)
    })
  }
})

describe('startNews: when GitHub does not start it', () => {
  for (const status of [401, 403, 404, 500]) {
    it(`a ${status} is reported, not marked done, and tried again by the next run (same slot)`, async () => {
      const s = setup([status])
      const first = await s.run(P(DAY, '09:00'))
      expect(first.started).toBe(false)
      expect(first.note).toContain(String(status))
      expect(first.note).not.toContain(TOKEN)
      expect(s.kv.data.has(KV_NEWS)).toBe(false)
      // the next 5-minute run retries, and this time GitHub says yes
      const second = await s.run(P(DAY, '09:05'))
      expect(second.started).toBe(true)
      expect(s.calls).toHaveLength(2)
      expect(s.kv.data.get(KV_NEWS)).toBe(`${DAY} 09:00`)
      // and then it is done for this slot
      await s.run(P(DAY, '09:10'))
      expect(s.calls).toHaveLength(2)
    })
  }

  it('keeps retrying every run while GitHub keeps refusing, until the slot’s 20 minutes are up', async () => {
    const s = setup([403, 403, 403, 403, 403])
    for (const min of [0, 5, 10, 15]) expect((await s.run(P(DAY, '17:00') + min * MIN)).started).toBe(false)
    expect(s.calls).toHaveLength(4)
    await s.run(P(DAY, '17:20'))
    expect(s.calls).toHaveLength(4)
  })

  it('a network error is reported, not marked done, and tried again by the next run', async () => {
    const s = setup([new Error('fetch failed: ECONNRESET')])
    const first = await s.run(P(DAY, '19:00'))
    expect(first.started).toBe(false)
    expect(first.note).toMatch(/could not reach GitHub/)
    expect(first.note).toContain('ECONNRESET')
    expect(s.kv.data.has(KV_NEWS)).toBe(false)
    const second = await s.run(P(DAY, '19:05'))
    expect(second.started).toBe(true)
    expect(s.calls).toHaveLength(2)
  })

  it('the token never appears in a note, even when the network error text contains it', async () => {
    const leaky = setup([new Error(`request failed: Authorization: Bearer ${TOKEN} timed out`)])
    const r = await leaky.run(P(DAY, '21:00'))
    expect(r.started).toBe(false)
    expect(r.note).toMatch(/could not reach GitHub/)
    expect(r.note).not.toContain(TOKEN)
    expect(JSON.stringify(r)).not.toContain(TOKEN)
    // not after a refusal or a success either
    const refused = setup([401])
    expect(JSON.stringify(await refused.run(P(DAY, '21:00')))).not.toContain(TOKEN)
    const ok = setup()
    expect(JSON.stringify(await ok.run(P(DAY, '21:00')))).not.toContain(TOKEN)
    // and the token is never written to the KV store
    for (const s of [leaky, refused, ok]) expect([...s.kv.data.values()].join(' ')).not.toContain(TOKEN)
  })
})

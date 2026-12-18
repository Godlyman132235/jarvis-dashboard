// The friend's Discord pings (jobs/friend.ts): fake GitHub for Sahaj's data (`mine`) and for his repo (`friend`),
// fake Discord (no live calls, no real webhook). Times are Perth (AWST, UTC+8, no daylight saving).
import { describe, expect, it, vi } from 'vitest'
import { ALERTS_STATE, BREAKING_STATE, friendEnv, friendMissing, friendQuiet, friendTestMessage, runFriendAlerts, runFriendBreaking, runFriendTest } from '../../jobs/friend'
import { FOOTER, type AlertState } from '../../app/src/lib/alerts'
import { quietState } from '../../app/src/lib/quiet'
import type { BreakingState } from '../../app/src/lib/breaking'
import type { Outlet, Story } from '../../app/src/news/core'
import { DataClient } from '../src/github'
import { FakeGithub } from './fakeGithub'

const WEBHOOK = 'https://discord.com/api/webhooks/123/abcDEF'
const ENV = { repo: 'mate/data', token: 'x', webhook: WEBHOOK }
const USNOW = new Date('2026-11-25T15:30:00Z') // Wed 10:30 New York (US open) = 23:30 Perth (his sleep)
const PERTH_TUE_10 = new Date('2026-11-24T02:00:00Z') // Tue 10:00 Perth: ASX open, the friend is free
const PERTH_TUE_0735 = new Date('2026-11-23T23:35:00Z') // Tue 07:35 Perth: ASX open, Sahaj still asleep (to 07:45), the friend is free
const PERTH_MON_1930 = new Date('2026-11-23T11:30:00Z') // Mon 19:30 Perth: Sahaj's Muay Thai

const nvdaLot = [{ id: 'l1', ticker: 'NVDA', exchange: 'US', date: '2025-01-01', units: 1, price: 1, fees: 0, currency: 'USD', source: 'manual' }]
const nvdaQuote = (price: number) => ({ price, prevClose: 100, currency: 'USD', name: 'NVIDIA', asOf: '2026-11-25T15:25:00Z', fetched: '2026-11-25T15:29:00Z', source: 'Yahoo Finance', stale: false })
// a 6% move for NVDA while the US is open
const SIX = 106

type Body = { content?: string; embeds?: { title: string; description: string; footer?: { text: string } }[]; allowed_mentions: { parse: string[] } }

/** Sahaj's jarvis-data: the quotes, news and the friend's state files (written only here). */
function mineData(quotes: Record<string, unknown> = { NVDA: nvdaQuote(SIX) }) {
  const gh = new FakeGithub()
  gh.set('market/top20.json', [])
  gh.set('market/quotes.json', quotes)
  gh.set('news/stories.json', [])
  gh.set('news/outlets.json', [])
  return { gh, data: new DataClient({ token: 'x', fetch: gh.fetch }) }
}

/** The friend's repo: read only. `settings` undefined = no alerts/settings.json file at all. */
function friendRepo(settings: Record<string, unknown> | undefined, lots: unknown[] = nvdaLot) {
  const gh = new FakeGithub()
  if (settings !== undefined) gh.set('alerts/settings.json', settings)
  gh.set('holdings/lots.json', lots)
  gh.set('watchlist.json', [])
  const data = new DataClient({ token: 'x', fetch: gh.fetch })
  return { gh, data }
}

/** Fake Discord: records every POST body and URL, answers 204 (sent). */
function discord(answer: () => Response = () => new Response(null, { status: 204 })) {
  const posts: { url: string; body: Body }[] = []
  const fetchFn = vi.fn(async (url: string | URL, init?: RequestInit) => {
    posts.push({ url: String(url), body: JSON.parse(String(init?.body)) })
    return answer()
  }) as unknown as typeof fetch
  return { posts, fetchFn }
}

/** Every write method of a client, spied so a test can prove none was called. */
function spyWrites(d: DataClient) {
  return [vi.spyOn(d, 'writeText'), vi.spyOn(d, 'update'), vi.spyOn(d, 'rewrite')]
}

describe('dashboard: set-up check', () => {
  it('all three secrets missing -> "not set up" message', () => {
    const msg = friendMissing(friendEnv({}))
    expect(msg).toMatch(/not set up/)
    expect(msg).not.toMatch(/DASHBOARD_DATA_REPO|DASHBOARD_DATA_TOKEN|DASHBOARD_DISCORD_WEBHOOK/)
  })

  it('only the webhook missing -> names DASHBOARD_DISCORD_WEBHOOK', () => {
    const msg = friendMissing({ repo: 'mate/data', token: 'x', webhook: null })
    expect(msg).toMatch(/DASHBOARD_DISCORD_WEBHOOK/)
    expect(msg).not.toMatch(/DASHBOARD_DATA_REPO|DASHBOARD_DATA_TOKEN/)
  })

  it('a non-Discord webhook counts as missing', () => {
    const msg = friendMissing({ repo: 'mate/data', token: 'x', webhook: 'https://example.com/hook' })
    expect(msg).toMatch(/DASHBOARD_DISCORD_WEBHOOK/)
    expect(friendMissing(ENV)).toBeNull()
  })

  it('the message never contains the token or the webhook value', () => {
    const token = 'tok_SECRET_77'
    const bad = 'https://example.com/secret-hook-zz'
    const a = friendMissing({ repo: 'mate/data', token, webhook: bad })!
    const b = friendMissing({ repo: null, token, webhook: WEBHOOK })!
    for (const m of [a, b]) {
      expect(m).not.toContain(token)
      expect(m).not.toContain('secret-hook-zz')
      expect(m).not.toContain('abcDEF')
      expect(m).not.toContain('discord.com')
    }
  })
})

describe('dashboard: when nothing is sent', () => {
  it('no discordSetUp -> nothing posted, no state written', async () => {
    const { data: mine, gh: mg } = mineData()
    const { gh, data: friend } = friendRepo({ priceAlerts: true })
    const { posts, fetchFn } = discord()
    const r = await runFriendAlerts(mine, { env: ENV, friend, now: USNOW, fetch: fetchFn, sleep: async () => {}, log: () => {} })
    expect(r.posted).toBe(false)
    expect(posts).toHaveLength(0)
    expect(mg.files.has(ALERTS_STATE)).toBe(false)
    expect(gh.writes).toBe(0)
  })

  it('priceAlerts false -> nothing posted, no state written', async () => {
    const { data: mine, gh: mg } = mineData()
    const { data: friend } = friendRepo({ discordSetUp: true, priceAlerts: false })
    const { posts, fetchFn } = discord()
    const r = await runFriendAlerts(mine, { env: ENV, friend, now: USNOW, fetch: fetchFn, sleep: async () => {}, log: () => {} })
    expect(r.posted).toBe(false)
    expect(posts).toHaveLength(0)
    expect(mg.files.has(ALERTS_STATE)).toBe(false)
  })
})

describe('dashboard: price alerts', () => {
  it('a +6% holding while the US is open and he is free -> one post to his webhook; state goes to mine only', async () => {
    const { gh: mg, data: mine } = mineData()
    const { gh: fg, data: friend } = friendRepo({ discordSetUp: true, quietHours: { from: '02:00', to: '06:00' } })
    const friendWrites = spyWrites(friend)
    const { posts, fetchFn } = discord()
    const r = await runFriendAlerts(mine, { env: ENV, friend, now: USNOW, fetch: fetchFn, sleep: async () => {}, log: () => {} })
    expect(r.posted).toBe(true)
    expect(posts).toHaveLength(1)
    expect(posts[0].url).toBe(WEBHOOK)
    expect(posts[0].body.content).toBe('Price alerts: 1')
    expect(posts[0].body.allowed_mentions).toEqual({ parse: [] })
    expect(posts[0].body.embeds![0].title).toMatch(/^▲ NVDA \+6\.00% · NVIDIA/)
    const st = mg.json<AlertState>(ALERTS_STATE)
    expect(Object.keys(st.sent!)).toEqual(['NVDA|up|5|2026-11-25'])
    expect(fg.files.has(ALERTS_STATE)).toBe(false)
    expect(fg.writes).toBe(0)
    for (const w of friendWrites) expect(w).not.toHaveBeenCalled()
  })
})

describe('dashboard: his quiet hours (not Sahaj routine)', () => {
  it('his own window 22:00-07:30 holds a 6% move at 23:30 Perth: nothing posted, alert held in state', async () => {
    const { gh: mg, data: mine } = mineData()
    const { data: friend } = friendRepo({ discordSetUp: true, quietHours: { from: '22:00', to: '07:30' } })
    const { posts, fetchFn } = discord()
    const r = await runFriendAlerts(mine, { env: ENV, friend, now: USNOW, fetch: fetchFn, sleep: async () => {}, log: () => {} })
    expect(r.posted).toBe(false)
    expect(posts).toHaveLength(0)
    const st = mg.json<AlertState>(ALERTS_STATE)
    expect(st.held).toMatchObject([{ ticker: 'NVDA', heldFor: 'quiet' }])
  })

  it('no quietHours set: the default 22:00-07:30 applies, same hold', async () => {
    const { gh: mg, data: mine } = mineData()
    const { data: friend } = friendRepo({ discordSetUp: true })
    const { posts, fetchFn } = discord()
    await runFriendAlerts(mine, { env: ENV, friend, now: USNOW, fetch: fetchFn, sleep: async () => {}, log: () => {} })
    expect(posts).toHaveLength(0)
    expect(mg.json<AlertState>(ALERTS_STATE).held).toMatchObject([{ ticker: 'NVDA', heldFor: 'quiet' }])
    expect(quietState(USNOW, friendQuiet({ discordSetUp: true })).kind).toBe('sleep')
  })

  it("Sahaj's routine does not apply: Tue 07:35 Perth (his sleep until 07:45, ASX open) with a 6% ASX move -> posted", async () => {
    // premise: Sahaj's own routine says asleep at this time (sleep ends 07:45), so his alerts would hold this move
    expect(quietState(PERTH_TUE_0735).kind).toBe('sleep')
    expect(quietState(PERTH_TUE_0735, friendQuiet({ discordSetUp: true })).kind).toBe('free')
    const { data: mine } = mineData({ 'VAS.AX': { price: 106, prevClose: 100, currency: 'AUD', name: 'Vanguard', asOf: '2026-11-23T23:30:00Z', fetched: '2026-11-23T23:33:00Z', source: 'Yahoo Finance', stale: false } })
    const { data: friend } = friendRepo({ discordSetUp: true }, [{ id: 'a1', ticker: 'VAS', exchange: 'ASX', date: '2025-01-01', units: 1, price: 1, fees: 0, currency: 'AUD', source: 'manual' }])
    const { posts, fetchFn } = discord()
    const r = await runFriendAlerts(mine, { env: ENV, friend, now: PERTH_TUE_0735, fetch: fetchFn, sleep: async () => {}, log: () => {} })
    expect(r.posted).toBe(true)
    expect(posts).toHaveLength(1)
    expect(posts[0].body.embeds![0].title).toMatch(/^▲ VAS \+6\.00%/)
  })

  it('the Muay Thai evening (Mon 19:30 Perth) is free for him, not quiet, under the default window', () => {
    expect(quietState(PERTH_MON_1930).kind).toBe('muaythai')
    expect(quietState(PERTH_MON_1930, friendQuiet({ discordSetUp: true })).kind).toBe('free')
  })
})

describe('dashboard: tickers missing from Sahaj quotes', () => {
  it('a holding with no quote in market/quotes.json is fetched through api, can alert, and is not written to market/quotes.json', async () => {
    const quotesBefore = { NVDA: nvdaQuote(100) }
    const { gh: mg, data: mine } = mineData(quotesBefore)
    const before = mg.files.get('market/quotes.json')
    const aapl = [{ id: 'l2', ticker: 'AAPL', exchange: 'US', date: '2025-01-01', units: 1, price: 1, fees: 0, currency: 'USD', source: 'manual' }]
    const { data: friend } = friendRepo({ discordSetUp: true, quietHours: { from: '02:00', to: '06:00' } }, aapl)
    const api = vi.fn(async (path: string) => {
      expect(path).toBe('/api/quotes?s=AAPL')
      return { AAPL: { price: 106, prevClose: 100, currency: 'USD', name: 'Apple', asOf: '2026-11-25T15:25:00Z', fetched: '2026-11-25T15:29:00Z', source: 'Yahoo Finance', stale: false } }
    }) as unknown as <T>(p: string) => Promise<T>
    const { posts, fetchFn } = discord()
    const r = await runFriendAlerts(mine, { env: ENV, friend, api, now: USNOW, fetch: fetchFn, sleep: async () => {}, log: () => {} })
    expect(r.posted).toBe(true)
    expect(posts[0].body.embeds![0].title).toMatch(/^▲ AAPL \+6\.00%/)
    expect(mg.files.get('market/quotes.json')).toBe(before)
    expect(mg.json<Record<string, unknown>>('market/quotes.json')).not.toHaveProperty('AAPL')
  })
})

describe('dashboard: breaking news', () => {
  const outlets = ['abc', 'smh', 'guardian'].map((id) => ({ id, name: id.toUpperCase(), url: `https://${id}.example`, feed: '', via: 'rss', country: 'AU', region: 'AU', desk: 'general', lean: null, rater: '', raterLabel: '', raterUrl: null, raterUpdated: null, factual: null, questionable: false, checked: '2026-11-01' })) as unknown as Outlet[]

  function story(now: Date): Story {
    const t = new Date(now.getTime() - 3600_000).toISOString()
    return {
      id: 'st1',
      title: 'Parliament passes major election bill',
      section: 'world',
      regions: ['AU'],
      topic: 'politics',
      articles: ['abc', 'smh', 'guardian'].map((o) => ({ outlet: o, url: `https://${o}.example/bill`, time: t, headline: 'Parliament passes major election bill' })),
      badges: [],
      tickers: [],
      first: t,
      last: t,
      score: 5,
    }
  }

  it('not set up -> nothing posted, no state written', async () => {
    const { gh: mg, data: mine } = mineData()
    const { data: friend } = friendRepo({ priceAlerts: true })
    const { posts, fetchFn } = discord()
    const r = await runFriendBreaking(mine, { stories: [story(PERTH_TUE_10)], outlets, env: ENV, friend, now: PERTH_TUE_10, fetch: fetchFn, sleep: async () => {}, log: () => {} })
    expect(r.posted).toBe(0)
    expect(posts).toHaveLength(0)
    expect(mg.files.has(BREAKING_STATE)).toBe(false)
  })

  it('set up, one qualifying story (AU politics, 3 outlets, 1 h old), existing state, free time -> one post; state written to mine', async () => {
    const { gh: mg, data: mine } = mineData()
    mg.set(BREAKING_STATE, { sent: {}, seen: {}, held: [], day: '2026-11-24', today: 0, updated: '2026-11-23T20:00:00.000Z' } satisfies BreakingState)
    const { gh: fg, data: friend } = friendRepo({ discordSetUp: true })
    const friendWrites = spyWrites(friend)
    const { posts, fetchFn } = discord()
    const r = await runFriendBreaking(mine, { stories: [story(PERTH_TUE_10)], outlets, env: ENV, friend, now: PERTH_TUE_10, fetch: fetchFn, sleep: async () => {}, log: () => {} })
    expect(r.posted).toBe(1)
    expect(posts).toHaveLength(1)
    expect(posts[0].url).toBe(WEBHOOK)
    expect(posts[0].body.content).toBe('🗞️ Breaking news')
    expect(posts[0].body.embeds![0].title).toBe('Parliament passes major election bill')
    const st = mg.json<BreakingState>(BREAKING_STATE)
    expect(Object.keys(st.sent)).toEqual(['st1'])
    expect(fg.writes).toBe(0)
    for (const w of friendWrites) expect(w).not.toHaveBeenCalled()
  })

  it('first run ever (no state): nothing posted, state written (remembers, does not flood)', async () => {
    const { gh: mg, data: mine } = mineData()
    const { data: friend } = friendRepo({ discordSetUp: true })
    const { posts, fetchFn } = discord()
    const r = await runFriendBreaking(mine, { stories: [story(PERTH_TUE_10)], outlets, env: ENV, friend, now: PERTH_TUE_10, fetch: fetchFn, sleep: async () => {}, log: () => {} })
    expect(r.posted).toBe(0)
    expect(posts).toHaveLength(0)
    expect(mg.files.has(BREAKING_STATE)).toBe(true)
    expect(Object.keys(mg.json<BreakingState>(BREAKING_STATE).sent)).toHaveLength(0)
  })
})

describe('dashboard: test message', () => {
  it('says TEST and the footer says "Research only. Not financial advice."', () => {
    const m = friendTestMessage(PERTH_TUE_10.getTime())
    expect(m.content).toMatch(/TEST/)
    expect(m.embeds![0].footer!.text).toBe('Research only. Not financial advice.')
    expect(m.embeds![0].footer!.text).toBe(FOOTER)
  })

  it('a bad webhook -> clear error that does not contain the webhook value', async () => {
    const bad = 'https://example.com/bad-hook-zz'
    const { posts, fetchFn } = discord()
    const err = await runFriendTest({ env: { repo: 'mate/data', token: 'x', webhook: bad }, now: PERTH_TUE_10, fetch: fetchFn, log: () => {} }).catch((e: Error) => e)
    expect(err).toBeInstanceOf(Error)
    expect((err as Error).message).toMatch(/DASHBOARD_DISCORD_WEBHOOK/)
    expect((err as Error).message).not.toContain('bad-hook-zz')
    expect(posts).toHaveLength(0)
  })

  it('Discord says the webhook is gone (404) -> clear error, address never shown', async () => {
    const { fetchFn } = discord(() => new Response('{"message":"Unknown Webhook"}', { status: 404 }))
    const err = await runFriendTest({ env: ENV, now: PERTH_TUE_10, fetch: fetchFn, sleep: async () => {}, log: () => {} }).catch((e: Error) => e)
    expect((err as Error).message).toMatch(/no longer exists/)
    expect((err as Error).message).not.toContain('abcDEF')
  })
})

describe('dashboard: logs', () => {
  it('a run that posts never logs the webhook address or its token', async () => {
    const token = 'tok_LOGCHECK_55'
    const { data: mine } = mineData()
    const { data: friend } = friendRepo({ discordSetUp: true, quietHours: { from: '02:00', to: '06:00' } })
    const { posts, fetchFn } = discord()
    const logs: string[] = []
    const r = await runFriendAlerts(mine, { env: { ...ENV, token }, friend, now: USNOW, fetch: fetchFn, sleep: async () => {}, log: (s) => logs.push(s) })
    expect(r.posted).toBe(true)
    expect(posts).toHaveLength(1)
    const all = logs.join('\n')
    expect(logs.some((l) => l.includes('dashboard: posted 1 message'))).toBe(true)
    expect(all).not.toMatch(/abcDEF|discord\.com|\/webhooks\/|123\/|tok_LOGCHECK_55/)
  })
})

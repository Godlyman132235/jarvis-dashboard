// The alerts job end to end: fake GitHub, fake Discord (no live calls, no real webhook).
import { describe, expect, it, vi } from 'vitest'
import { runAlerts } from '../../jobs/alerts'
import { DataClient } from '../src/github'
import { FakeGithub } from './fakeGithub'

const WEBHOOK = 'https://discord.com/api/webhooks/123456789012345678/SECRETtoken_abc-123'
const USNOW = new Date('2026-11-25T15:30:00Z') // Wed 10:30 New York (US open) = 23:30 Perth (sleeping)

const lots = [{ id: 'l1', ticker: 'NVDA', exchange: 'US', date: '2025-01-01', units: 1, price: 1, fees: 0, currency: 'USD', source: 'manual' }]
const nvdaQuote = (price: number) => ({ price, prevClose: 100, currency: 'USD', name: 'NVIDIA', asOf: '2026-11-25T15:25:00Z', fetched: '2026-11-25T15:29:00Z', source: 'Yahoo Finance', stale: false })

function setup(price: number, extra: Record<string, unknown> = {}) {
  const gh = new FakeGithub()
  gh.set('holdings/lots.json', lots)
  gh.set('watchlist.json', [])
  gh.set('market/top20.json', [])
  gh.set('market/quotes.json', { NVDA: nvdaQuote(price) })
  gh.set('news/outlets.json', [])
  for (const [k, v] of Object.entries(extra)) gh.set(k, v)
  const posts: { url: string; body: { content?: string; embeds?: { title: string; description: string }[]; allowed_mentions: { parse: string[] } } }[] = []
  const discord = vi.fn(async (url: string | URL, init?: RequestInit) => {
    posts.push({ url: String(url), body: JSON.parse(String(init?.body)) })
    return new Response(null, { status: 204 })
  }) as unknown as typeof fetch
  return { gh, data: new DataClient({ token: 't', fetch: gh.fetch }), posts, discord }
}

describe('alerts job', () => {
  it('during sleep a 5% alert is held, nothing is posted, state records the queue', async () => {
    const { gh, data, posts, discord } = setup(105)
    const r = await runAlerts(data, { now: USNOW, webhook: WEBHOOK, fetch: discord, log: () => {} })
    expect(posts).toHaveLength(0)
    expect(r.held).toBe(1)
    const st = gh.json<{ held: { ticker: string; heldFor: string }[]; sent: object; lastRun: string }>('alerts/state.json')
    expect(st.held).toMatchObject([{ ticker: 'NVDA', heldFor: 'quiet' }])
    expect(st.lastRun).toBe(USNOW.toISOString())
  })

  it('during sleep a 15% alert is sent now, with the wake line and safe mentions, and marked sent', async () => {
    const { gh, data, posts, discord } = setup(116, {
      'news/stories.json': [{ id: 's1', title: 'Chip maker @everyone jumps <@1> on **record** orders', section: 'finance', regions: ['US'], topic: 'economy', articles: [{ outlet: 'abc', url: 'https://news.example/nvda', time: '2026-11-25T15:00:00Z', headline: 'x' }], badges: [], tickers: ['NVDA'], first: '2026-11-25T15:00:00Z', last: '2026-11-25T15:00:00Z', score: 9 }],
      'news/outlets.json': [{ id: 'abc', name: 'ABC News' }],
    })
    const r = await runAlerts(data, { now: USNOW, webhook: WEBHOOK, fetch: discord, log: () => {} })
    expect(posts).toHaveLength(1)
    expect(posts[0].url).toBe(WEBHOOK)
    expect(posts[0].body.allowed_mentions).toEqual({ parse: ['everyone'] })
    expect(posts[0].body.content).toMatch(/^@everyone Big move: ▲ NVDA \+16\.00%/)
    const e = posts[0].body.embeds![0]
    expect(e.title).toMatch(/^▲ NVDA \+16\.00%/)
    expect(e.description).toContain('Reason (top matching story): [Chip maker everyone jumps on record orders](https://news.example/nvda) · ABC News')
    expect(e.description).not.toMatch(/@|<@/)
    expect(r.sent).toBe(1)
    const st = gh.json<{ sent: Record<string, string>; held: unknown[] }>('alerts/state.json')
    expect(Object.keys(st.sent)).toEqual(['NVDA|up|15|2026-11-25'])
    expect(st.held).toHaveLength(0)
  })

  it('does not send the same alert twice', async () => {
    const { data, posts, discord } = setup(116)
    await runAlerts(data, { now: USNOW, webhook: WEBHOOK, fetch: discord, log: () => {} })
    await runAlerts(data, { now: new Date(USNOW.getTime() + 1800_000), webhook: WEBHOOK, fetch: discord, log: () => {} })
    expect(posts).toHaveLength(1)
  })

  it('held alerts release as "While you were away" when Sahaj is free (07:45 Perth)', async () => {
    const { data, posts, discord } = setup(105)
    await runAlerts(data, { now: USNOW, webhook: WEBHOOK, fetch: discord, log: () => {} }) // 23:30 Perth: held
    await runAlerts(data, { now: new Date('2026-11-25T23:44:00Z'), webhook: WEBHOOK, fetch: discord, log: () => {} }) // 07:44 Perth: still asleep
    expect(posts).toHaveLength(0)
    const r = await runAlerts(data, { now: new Date('2026-11-25T23:45:00Z'), webhook: WEBHOOK, fetch: discord, log: () => {} }) // 07:45 Perth
    expect(r.released).toBe(1)
    expect(posts).toHaveLength(1)
    expect(posts[0].body.content).toBe('While you were away: 1 held')
    expect(posts[0].body.allowed_mentions).toEqual({ parse: [] })
    expect(posts[0].body.embeds![0].description).toContain('While you were away: held since Wed 23:30 AWST')
    expect(posts[0].body.embeds![0].description).toContain('Reason: no clear reason found')
  })

  it('snooze pauses everything', async () => {
    const { gh, data, posts, discord } = setup(116, { 'alerts/settings.json': { snoozeUntil: '2026-11-26T00:00:00Z' } })
    const r = await runAlerts(data, { now: USNOW, webhook: WEBHOOK, fetch: discord, log: () => {} })
    expect(posts).toHaveLength(0)
    expect(r.posted).toBe(false)
    expect(Object.keys(gh.json<{ sent: object }>('alerts/state.json').sent)).toHaveLength(0)
  })

  it('suspect and stale quotes are skipped and reported', async () => {
    const { data, posts, discord } = setup(300) // +200%
    const logs: string[] = []
    await runAlerts(data, { now: USNOW, webhook: WEBHOOK, fetch: discord, log: (s) => logs.push(s) })
    expect(posts).toHaveLength(0)
    expect(logs.join('\n')).toMatch(/skipped NVDA: suspect/)
  })

  it('no webhook: a clear message, and nothing is marked as sent', async () => {
    const { gh, data } = setup(116)
    await expect(runAlerts(data, { now: USNOW, webhook: null, log: () => {} })).rejects.toThrow(/DISCORD_WEBHOOK_URL secret is missing/)
    expect(gh.files.has('alerts/state.json')).toBe(false)
  })

  it('a deleted webhook (404) stops with a clear message, never shows the address, and keeps the alert for later', async () => {
    const { gh, data } = setup(116)
    const dead = vi.fn(async () => new Response('{"message":"Unknown Webhook"}', { status: 404 })) as unknown as typeof fetch
    const err = await runAlerts(data, { now: USNOW, webhook: WEBHOOK, fetch: dead, log: () => {} }).catch((e: Error) => e)
    expect(err).toBeInstanceOf(Error)
    expect((err as Error).message).toMatch(/Alerts stopped: Discord says this webhook no longer exists/)
    expect((err as Error).message).not.toContain('SECRETtoken')
    expect(gh.files.has('alerts/state.json')).toBe(false)
  })

  it('a 429 is retried using retry_after', async () => {
    const { data, posts } = setup(116)
    const answers = [new Response('{"retry_after":0.01}', { status: 429 }), new Response(null, { status: 204 })]
    const f = vi.fn(async (url: string | URL, init?: RequestInit) => {
      posts.push({ url: String(url), body: JSON.parse(String(init?.body)) })
      return answers.shift()!
    }) as unknown as typeof fetch
    const r = await runAlerts(data, { now: USNOW, webhook: WEBHOOK, fetch: f, sleep: async () => {}, log: () => {} })
    expect(r.posted).toBe(true)
    expect(posts).toHaveLength(2)
  })

  it('logs never contain the webhook address', async () => {
    const { data, discord } = setup(116)
    const logs: string[] = []
    await runAlerts(data, { now: USNOW, webhook: WEBHOOK, fetch: discord, log: (s) => logs.push(s) })
    expect(logs.join('\n')).not.toMatch(/SECRETtoken|discord\.com\/api/)
  })
})

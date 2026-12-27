// J18: the Sunday digest end to end, on a saved made-up week, with a fake GitHub, price service and Discord.
import { describe, expect, it } from 'vitest'
import { DIGEST_STATE, runDigest } from '../../jobs/digest'
import type { Api } from '../../jobs/prices'
import type { Outlet, Story } from '../../app/src/news/core'
import { DataClient } from '../src/github'
import { FakeGithub } from './fakeGithub'

const HOOK = 'https://discord.com/api/webhooks/1/abc'
const SUNDAY = new Date('2027-01-03T02:00:00Z') // Sun 10:00 Perth
const lot = { id: 'l1', ticker: 'NVDA', exchange: 'US', date: '2026-06-01', units: 10, price: 90, fees: 0, currency: 'USD', source: 'manual' }
const vas = { id: 'l2', ticker: 'VAS', exchange: 'ASX', date: '2026-06-01', units: 20, price: 80, fees: 0, currency: 'AUD', source: 'manual' }
const note = { id: 'd1', ticker: 'NVDA', action: 'buy', day: '2026-06-01', reason: 'Made-up reason: data centre demand', price: null, later: '', created: '2026-06-01T00:00:00Z', updated: '2026-06-01T00:00:00Z' }

// daily candles as Yahoo stamps them: the open of each day (14:30 UTC in New York, 23:00 UTC the day before in Sydney)
const candles = (days: [string, number][], at: string) => days.map(([d, c]) => ({ t: Date.parse(`${d}T${at}Z`) / 1000, o: c, h: c, l: c, c, v: 1 }))
const CHARTS: Record<string, unknown> = {
  NVDA: { quote: { currency: 'USD' }, points: candles([['2026-12-24', 100], ['2026-12-28', 104], ['2026-12-31', 110]], '14:30:00') },
  'VAS.AX': { quote: { currency: 'AUD' }, points: candles([['2026-12-24', 100], ['2026-12-31', 97]], '01:00:00') },
}
const api: Api = async <T,>(path: string) => {
  if (path.startsWith('/api/fxseries')) return { rates: [{ date: '2026-12-24', rate: 1.5 }, { date: '2026-12-31', rate: 1.6 }] } as T
  return CHARTS[decodeURIComponent(path.split('s=')[1].split('&')[0])] as T
}

function setup(o: { lots?: unknown[]; watch?: unknown[]; status?: number } = {}) {
  const gh = new FakeGithub()
  gh.set('holdings/lots.json', o.lots ?? [lot, vas])
  gh.set('watchlist.json', o.watch ?? [])
  gh.set('portfolio/decisions.json', [note])
  const sent: string[] = []
  const discord = (async (_u: string, init: RequestInit) => (sent.push(String(init.body)), new Response(null, { status: o.status ?? 204 }))) as unknown as typeof fetch
  const data = new DataClient({ token: 't', fetch: gh.fetch })
  const run = (now = SUNDAY, stories: Story[] = []) => runDigest(data, { stories, outlets: [{ id: 'abc', name: 'ABC News' } as Outlet], now, webhook: HOOK, fetch: discord, api, log: () => {} })
  return { gh, sent, run }
}
const reasons = { week: '2027-01-03', written: '2027-01-02T23:10:00Z', items: { d1: { verdict: 'untested', why: 'No company news this week.', url: null } } }
const story: Story = {
  id: 's1', title: 'Nvidia shares surge on record orders', section: 'finance', regions: ['US'], topic: 'economy', badges: [], tickers: ['NVDA'], first: '2026-12-29T02:00:00Z', last: '2026-12-29T03:00:00Z', score: 1,
  articles: [{ outlet: 'abc', url: 'https://example.com/a', time: '2026-12-29T02:00:00Z', headline: 'Nvidia shares surge on record orders' }],
}

describe('Sunday digest', () => {
  it('posts the saved week once, in A$, with the news kept from Tuesday', async () => {
    const { gh, sent, run } = setup()
    gh.set('news/reasons.json', reasons)
    await run(new Date('2026-12-29T04:00:00Z'), [story]) // Tuesday: only keeps the story
    expect(sent).toHaveLength(0)
    await run()
    await run(new Date('2027-01-03T04:00:00Z'))
    expect(sent).toHaveLength(1)
    const m = JSON.parse(sent[0])
    // NVDA 10×100×1.5 → 10×110×1.6 = +A$260; VAS 20×(97−100) = −A$60; together +A$200 on A$3,500
    expect(m.content).toContain('week of Mon 28 Dec to Sun 3 Jan')
    expect(m.content).toContain('Your holdings: +A$200.00 (+5.71%)')
    const text = m.embeds[0].description
    expect(text).toContain('NVDA ▲ +A$260.00 (+17.33%)')
    expect(text).toContain('VAS ▼ −A$60.00 (−3.00%)')
    expect(text).toContain('[Nvidia shares surge on record orders](https://example.com/a) · ABC News')
    expect(text).toContain('Made-up reason: data centre demand')
    expect(text).toContain('Nothing this week tests it: No company news this week.')
    expect(text).toContain('No reason written down')
    expect(gh.json<{ sent: string }>(DIGEST_STATE).sent).toBe('2027-01-03')
  })

  it('works in a week with no news', async () => {
    const { sent, run } = setup()
    await run(new Date('2027-01-03T05:30:00Z')) // 13:30: stops waiting for the check
    const text = JSON.parse(sent[0]).embeds[0].description
    expect(text).toContain('No clear reason found.')
    expect(text).toContain('Not checked against this week: judge it yourself.')
  })

  it('waits for the morning, the check and quiet hours; other days post nothing', async () => {
    const { sent, run } = setup()
    expect(await run(new Date('2027-01-02T23:30:00Z'))).toBe('not time yet') // Sun 07:30
    expect(await run()).toContain('waiting for the check')
    expect(await run(new Date('2027-01-04T02:00:00Z'))).toBe('not time yet') // Monday
    expect(sent).toHaveLength(0)
  })

  it('with nothing held, reports the watchlist; with nothing at all, says nothing', async () => {
    const watch = setup({ lots: [], watch: [{ id: 'w', ticker: 'NVDA', name: 'NVIDIA', listed: true }] })
    await watch.run(new Date('2027-01-03T05:30:00Z'))
    expect(JSON.parse(watch.sent[0]).content).toContain('You hold nothing yet')
    expect(JSON.parse(watch.sent[0]).embeds[0].description).toContain('NVDA ▲ +10.00% · US$100.00 → 110.00')
    const empty = setup({ lots: [] })
    await empty.run()
    expect(empty.sent).toHaveLength(0)
  })

  it('tries again when Discord refuses', async () => {
    const { gh, run } = setup({ status: 500 })
    gh.set('news/reasons.json', reasons)
    await expect(run()).rejects.toThrow('not sent')
    expect(gh.json<{ sent: string | null }>(DIGEST_STATE).sent).toBeNull()
  })
})

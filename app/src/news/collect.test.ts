import { describe, expect, it } from 'vitest'
import { avArticles, fetchAll } from './collect'
import type { Outlet } from './core'

const AV = {
  feed: [
    { title: 'Nvidia beats estimates', url: 'https://x.example/nv', time_published: '20261126T043000', source: 'Benzinga', overall_sentiment_score: 0.1,
      ticker_sentiment: [{ ticker: 'NVDA', relevance_score: '0.9', ticker_sentiment_score: '0.41' }, { ticker: 'AMD', relevance_score: '0.2', ticker_sentiment_score: '-0.5' }] },
    { title: 'Markets slide on rate fears', url: 'https://x.example/m', time_published: '20261126T050000', source: 'Reuters', overall_sentiment_score: -0.2 },
  ],
}

describe('Alpha Vantage scores', () => {
  it('per-ticker score preferred over overall; band label; who scored it', () => {
    const [nv, mk] = avArticles(AV, [{ ticker: 'NVDA', name: 'NVIDIA' }])
    expect(nv).toMatchObject({ sentiment: 0.41, sentimentLabel: 'Bullish', sentimentBy: 'alphavantage', time: '2026-11-26T04:30:00Z', outletName: 'Benzinga' })
    expect(mk).toMatchObject({ sentiment: -0.2, sentimentLabel: 'Somewhat bearish' })
  })
})

describe('feeds', () => {
  it('a failing feed is reported, not fatal', async () => {
    const o = (id: string, feed: string) => ({ id, feed, via: 'rss' } as Outlet)
    const f = (async (u: string) => (u.includes('bad') ? new Response('no', { status: 500 }) : new Response('<rss><item><title>Hello world news</title><link>https://a.example/1</link><pubDate>Thu, 26 Nov 2026 04:00:00 GMT</pubDate></item></rss>'))) as unknown as typeof fetch
    const r = await fetchAll([o('good', 'https://good.example'), o('bad', 'https://bad.example')], f)
    expect(r.articles).toHaveLength(1)
    expect(r.feeds.find((x) => x.outlet === 'bad')).toMatchObject({ ok: false, error: 'HTTP 500' })
  })
})

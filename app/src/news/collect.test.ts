import { describe, expect, it } from 'vitest'
import { AV_TOPICS, avArticles, collect, fetchAll, fetchSentiment, isHubPage, matchAv, type AvArticle } from './collect'
import type { Outlet, Story } from './core'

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

// ---------- fixtures for the Alpha Vantage tests below ----------
const NOW = new Date('2026-11-26T04:00:00Z')
const WATCH = [{ ticker: 'NVDA', name: 'NVIDIA Corporation' }, { ticker: 'BHP.AX', name: 'BHP Group' }]
const KEY = 'SECRETKEY123'

interface AvItem {
  title: string
  url: string
  time_published: string
  source: string
  overall_sentiment_score: number
  ticker_sentiment?: { ticker: string; relevance_score: string; ticker_sentiment_score: string }[]
}
const item = (title: string, url: string, o: Partial<AvItem> = {}): AvItem => ({ title, url, time_published: '20261126T030000', source: 'Benzinga', overall_sentiment_score: 0.1, ...o })
const about = (ticker: string, relevance: string, score = '0.4') => [{ ticker, relevance_score: relevance, ticker_sentiment_score: score }]

const NV_HEAD = 'Nvidia shares jump after Jensen Huang returns as chief executive'
const NV_SAME_EVENT = 'Nvidia shares jump as Jensen Huang returns to chief executive role' // groups with NV_HEAD

const avArt = (headline: string, url: string, ours = false): AvArticle => ({
  outlet: 'av:benzinga',
  outletName: 'Benzinga',
  ours,
  url,
  time: '2026-11-26T03:00:00Z',
  headline,
  description: null,
  opinion: false,
  sentiment: 0.2,
  sentimentLabel: 'Somewhat bullish',
  sentimentBy: 'alphavantage',
})

describe('avArticles: ours', () => {
  const one = (ticker_sentiment?: AvItem['ticker_sentiment']) => avArticles({ feed: [item('Chip stocks rally', 'https://x.example/a', { ticker_sentiment })] }, WATCH)[0]

  it('is true only when the article is about one of our tickers with relevance of at least 0.3', () => {
    expect(one(about('NVDA', '0.9')).ours).toBe(true)
    expect(one(about('NVDA', '0.3')).ours).toBe(true) // the line itself counts
    expect(one(about('NVDA', '0.29')).ours).toBe(false) // a passing mention
    expect(one(about('AMD', '0.95')).ours).toBe(false) // relevant, but not ours
    expect(one([]).ours).toBe(false)
    expect(one(undefined).ours).toBe(false)
  })

  it('matches a .AX name against the bare symbol Alpha Vantage uses, in any case', () => {
    expect(one(about('BHP', '0.8')).ours).toBe(true)
    expect(one(about('nvda', '0.8')).ours).toBe(true)
  })

  it('judges ours by the most relevant of our tickers and scores with that one', () => {
    const a = one([...about('BHP', '0.1', '-0.9'), ...about('NVDA', '0.7', '0.5'), ...about('AMD', '0.99', '0.9')])
    expect(a).toMatchObject({ ours: true, sentiment: 0.5 })
  })

  it('skips items that cannot be shown: no title, a non-web link, a bad time, a score that is not a number', () => {
    const feed = [
      item('', 'https://x.example/1'),
      item('No link scheme', 'ftp://x.example/2'),
      item('Bad time', 'https://x.example/3', { time_published: 'yesterday' }),
      item('Bad score', 'https://x.example/4', { overall_sentiment_score: Number.NaN }),
      item('Fine', 'https://x.example/5'),
    ]
    expect(avArticles({ feed }, WATCH).map((a) => a.url)).toEqual(['https://x.example/5'])
    expect(avArticles({}, WATCH)).toEqual([])
  })
})

describe('matchAv: which Alpha Vantage articles belong with Jarvis news', () => {
  const ours = [
    { url: 'https://g.example/nv', headline: NV_HEAD },
    { url: 'https://g.example/fed', headline: 'Fed holds interest rates steady' },
  ]

  it('keeps an article with the same URL as one of ours, whatever its headline says', () => {
    const a = avArt('A completely different title', 'https://g.example/nv')
    expect(matchAv([a], ours)).toEqual([a])
  })

  it('keeps an article about one of our tickers (ours flag), whatever its headline says', () => {
    const a = avArt('Chip stocks rally', 'https://other.example/1', true)
    expect(matchAv([a], ours)).toEqual([a])
    expect(matchAv([a], [])).toEqual([a]) // even when we have no articles of our own
  })

  it('keeps an article about the same event (headline match) with a different URL', () => {
    const a = avArt(NV_SAME_EVENT, 'https://other.example/nvda-boss')
    expect(matchAv([a], ours)).toEqual([a])
  })

  it('drops an unrelated article', () => {
    expect(matchAv([avArt('Oil prices slip as demand worries mount', 'https://other.example/oil')], ours)).toEqual([])
  })

  it('drops an article that shares only one word or only looks similar (a different event)', () => {
    expect(matchAv([avArt('Nvidia faces new export curbs in China', 'https://other.example/curbs')], ours)).toEqual([])
    expect(matchAv([avArt('RBA holds interest rates steady', 'https://other.example/rba')], ours)).toEqual([]) // RBA is not the Fed
  })

  it('keeps the original order and does not change its input', () => {
    const list = [avArt('Oil prices slip as demand worries mount', 'https://o.example/1'), avArt(NV_SAME_EVENT, 'https://o.example/2'), avArt('x', 'https://g.example/fed'), avArt('Chip stocks rally', 'https://o.example/3', true)]
    const copy = [...list]
    expect(matchAv(list, ours).map((a) => a.url)).toEqual(['https://o.example/2', 'https://g.example/fed', 'https://o.example/3'])
    expect(list).toEqual(copy)
  })

  it('with nothing of ours and no ticker match, nothing is kept', () => {
    expect(matchAv([avArt(NV_HEAD, 'https://o.example/1')], [])).toEqual([])
    expect(matchAv([], ours)).toEqual([])
  })
})

// ---------- fetchSentiment ----------
type Body = string | Response | Error | Record<string, unknown>
const LIMIT = 'Thank you for using Alpha Vantage! Our standard API rate limit is 25 requests per day.'

/** Fake Alpha Vantage: `reply(topic, nth call)` answers each call; every URL is recorded. */
function fakeAv(reply: (topic: string, n: number) => Body = () => ({ feed: [item('Chip stocks rally', 'https://x.example/a', { ticker_sentiment: about('NVDA', '0.9') })] })) {
  const urls: string[] = []
  const f = (async (u: string | URL) => {
    urls.push(String(u))
    const topic = new URL(String(u)).searchParams.get('topics') ?? ''
    const b = reply(topic, urls.length)
    if (b instanceof Error) throw b
    if (b instanceof Response) return b
    return new Response(typeof b === 'string' ? b : JSON.stringify(b))
  }) as unknown as typeof fetch
  return { f, urls, params: () => urls.map((u) => new URL(u).searchParams) }
}

describe('fetchSentiment: one call per topic', () => {
  it('makes 3 calls, one topic each, newest first, limit 1000, never a comma list and never tickers', async () => {
    expect(AV_TOPICS).toEqual(['financial_markets', 'economy_macro', 'earnings'])
    const av = fakeAv()
    const r = await fetchSentiment(KEY, WATCH, av.f, 0)
    expect(r.calls).toBe(3)
    expect(av.urls).toHaveLength(3)
    expect(av.params().map((p) => p.get('topics'))).toEqual(['financial_markets', 'economy_macro', 'earnings'])
    for (const p of av.params()) {
      expect(p.get('function')).toBe('NEWS_SENTIMENT')
      expect(p.get('sort')).toBe('LATEST')
      expect(p.get('limit')).toBe('1000')
      expect(p.get('apikey')).toBe(KEY)
      expect(p.get('topics')).not.toContain(',') // "a,b" means a AND b: it returned nothing
      expect(p.has('tickers')).toBe(false) // 30 tickers ANDed together returned nothing too
    }
    expect(av.urls.every((u) => u.startsWith('https://www.alphavantage.co/query?'))).toBe(true)
    expect(r.notes).toEqual([])
  })

  it('url-encodes the key', async () => {
    const av = fakeAv()
    await fetchSentiment('a b/c&d', WATCH, av.f, 0)
    for (const p of av.params()) expect(p.get('apikey')).toBe('a b/c&d')
    expect(av.urls.every((u) => u.includes('apikey=a%20b%2Fc%26d'))).toBe(true)
  })

  it('collects the articles of every topic, scored with our ticker where it applies', async () => {
    const av = fakeAv((topic) => ({ feed: [item(`Story from ${topic}`, `https://x.example/${topic}`, { ticker_sentiment: about('NVDA', '0.8', '0.5') })] }))
    const r = await fetchSentiment(KEY, WATCH, av.f, 0)
    expect(r.articles.map((a) => a.url)).toEqual(['https://x.example/financial_markets', 'https://x.example/economy_macro', 'https://x.example/earnings'])
    expect(r.articles.every((a) => a.ours && a.sentiment === 0.5)).toBe(true)
  })

  it('waits between calls, not before the first', async () => {
    const t0 = Date.now()
    await fetchSentiment(KEY, WATCH, fakeAv().f, 40)
    expect(Date.now() - t0).toBeGreaterThanOrEqual(70) // two pauses of 40 ms (a timer may fire a ms early)
  })

  describe('a refusal stops the next calls', () => {
    it.each([
      ['Information', { Information: LIMIT }],
      ['Note', { Note: LIMIT }],
      ['Error Message', { 'Error Message': 'Invalid API call.' }],
    ])('"%s" on the second topic: 2 calls, the first topic kept, the message noted', async (_k, refusal) => {
      const av = fakeAv((_t, n) => (n === 2 ? refusal : { feed: [item('First topic story', 'https://x.example/1')] }))
      const r = await fetchSentiment(KEY, WATCH, av.f, 0)
      expect(av.urls).toHaveLength(2)
      expect(r.calls).toBe(2)
      expect(r.articles.map((a) => a.url)).toEqual(['https://x.example/1'])
      expect(r.notes).toEqual([`economy_macro: ${String(Object.values(refusal)[0])}`])
    })

    it('on the very first topic: 1 call, nothing kept', async () => {
      const av = fakeAv(() => ({ Information: LIMIT }))
      const r = await fetchSentiment(KEY, WATCH, av.f, 0)
      expect(av.urls).toHaveLength(1)
      expect(r).toMatchObject({ calls: 1, articles: [] })
      expect(r.notes).toEqual([`financial_markets: ${LIMIT}`])
    })

    it('a very long message is cut to 160 characters', async () => {
      const r = await fetchSentiment(KEY, WATCH, fakeAv(() => ({ Information: 'x'.repeat(500) })).f, 0)
      expect(r.notes).toEqual([`financial_markets: ${'x'.repeat(160)}`])
    })
  })

  describe('a topic with nothing to show is noted, and the rest carry on', () => {
    it('0 articles: "earnings: 0 articles" (an empty feed, a missing feed, or only unusable items)', async () => {
      for (const empty of [{ feed: [] }, {}, { feed: [item('', 'https://x.example/no-title')] }]) {
        const av = fakeAv((t) => (t === 'earnings' ? empty : { feed: [item(`Story ${t}`, `https://x.example/${t}`)] }))
        const r = await fetchSentiment(KEY, WATCH, av.f, 0)
        expect(r.calls).toBe(3)
        expect(r.notes).toEqual(['earnings: 0 articles'])
        expect(r.articles).toHaveLength(2)
      }
    })

    it('an HTTP error: "financial_markets: HTTP 503", then the other two topics are still asked', async () => {
      const av = fakeAv((t) => (t === 'financial_markets' ? new Response('down', { status: 503 }) : { feed: [item(`Story ${t}`, `https://x.example/${t}`)] }))
      const r = await fetchSentiment(KEY, WATCH, av.f, 0)
      expect(r.calls).toBe(3)
      expect(r.notes).toEqual(['financial_markets: HTTP 503'])
      expect(r.articles).toHaveLength(2)
    })

    it('a network error: the error text is noted, then the other topics are still asked', async () => {
      const av = fakeAv((t) => (t === 'economy_macro' ? new Error('ECONNRESET') : { feed: [item(`Story ${t}`, `https://x.example/${t}`)] }))
      const r = await fetchSentiment(KEY, WATCH, av.f, 0)
      expect(r.calls).toBe(3)
      expect(r.notes).toEqual(['economy_macro: ECONNRESET'])
      expect(r.articles).toHaveLength(2)
    })

    it('an answer that is not JSON is noted against its topic', async () => {
      const r = await fetchSentiment(KEY, WATCH, fakeAv((t) => (t === 'earnings' ? '<html>oops</html>' : { feed: [item(`Story ${t}`, `https://x.example/${t}`)] })).f, 0)
      expect(r.calls).toBe(3)
      expect(r.notes).toHaveLength(1)
      expect(r.notes[0]).toMatch(/^earnings: /)
      expect(r.articles).toHaveLength(2)
    })

    it('everything failing gives 3 notes, 3 calls and no articles', async () => {
      const r = await fetchSentiment(KEY, WATCH, fakeAv(() => new Response('no', { status: 500 })).f, 0)
      expect(r).toMatchObject({ calls: 3, articles: [], notes: ['financial_markets: HTTP 500', 'economy_macro: HTTP 500', 'earnings: HTTP 500'] })
    })
  })

  it('the key never appears in the notes (refusal, HTTP error, network error, empty feed)', async () => {
    for (const reply of [() => ({ Information: LIMIT }), () => new Response('no', { status: 401 }), () => new Error('ECONNRESET'), () => ({ feed: [] })] as (() => Body)[]) {
      const r = await fetchSentiment(KEY, WATCH, fakeAv(reply).f, 0)
      expect(r.notes.length).toBeGreaterThan(0)
      expect(JSON.stringify(r.notes)).not.toContain(KEY)
      expect(JSON.stringify(r.notes)).not.toContain('apikey')
    }
  })
})

// ---------- collect() with a fake network ----------
const outlet = (id: string, lean: number | null = 0, p: Partial<Outlet> = {}): Outlet => ({
  id, name: id.toUpperCase(), url: `https://${id}.example`, feed: `https://${id}.example/rss`, via: 'rss', country: 'US', region: 'US', desk: 'finance', lean,
  rater: 'Media Bias/Fact Check', raterLabel: 'x', raterUrl: null, raterUpdated: null, factual: 'High', questionable: false, checked: '2026-11-26', ...p,
})
const rssItem = (title: string, link: string, pub = 'Thu, 26 Nov 2026 03:00:00 GMT') => `<item><title>${title}</title><link>${link}</link><pubDate>${pub}</pubDate></item>`

/** RSS feeds by outlet id + Alpha Vantage answers by topic, behind one fetch (as in the job). */
function network(feeds: Record<string, string[]>, av: (topic: string, n: number) => Body = () => ({ feed: [] })) {
  const asked: string[] = []
  let n = 0
  const f = (async (u: string | URL) => {
    const url = String(u)
    asked.push(url)
    if (url.includes('alphavantage.co')) {
      const b = av(new URL(url).searchParams.get('topics') ?? '', ++n)
      if (b instanceof Error) throw b
      if (b instanceof Response) return b
      return new Response(typeof b === 'string' ? b : JSON.stringify(b))
    }
    const id = new URL(url).hostname.split('.')[0]
    return new Response(`<rss>${(feeds[id] ?? []).join('')}</rss>`)
  }) as unknown as typeof fetch
  return { f, avCalls: () => asked.filter((u) => u.includes('alphavantage.co')) }
}

const run = (net: ReturnType<typeof network>, o: Partial<Parameters<typeof collect>[0]> = {}) =>
  collect({ outlets: [outlet('guardian', -0.3), outlet('bbc', 0)], watch: WATCH, held: ['NVDA'], now: NOW, fetch: net.f, avKey: KEY, avPauseMs: 0, ...o })

const allArticles = (stories: Story[]) => stories.flatMap((s) => s.articles)

describe('collect with Alpha Vantage', () => {
  it('an Alpha Vantage article with the same URL as one of our articles scores that article (no second copy)', async () => {
    const net = network(
      { guardian: [rssItem(NV_HEAD, 'https://guardian.example/nv')], bbc: [rssItem('Markets steady ahead of the central bank decision', 'https://bbc.example/m')] },
      (t) => (t === 'financial_markets' ? { feed: [item('Nvidia surges on CEO return', 'https://guardian.example/nv', { ticker_sentiment: about('NVDA', '0.9', '0.41') })] } : { feed: [] }),
    )
    const r = await run(net)
    const nv = r.stories.find((s) => s.tickers.includes('NVDA'))!
    expect(nv.section).toBe('finance')
    expect(nv.articles).toHaveLength(1)
    expect(nv.articles[0]).toMatchObject({ outlet: 'guardian', url: 'https://guardian.example/nv', sentiment: 0.41, sentimentLabel: 'Bullish', sentimentBy: 'alphavantage', headline: NV_HEAD })
    expect(r.extraOutlets).toEqual({}) // no Alpha Vantage outlet was added: the Guardian article itself carries the score
    expect(r.av).toMatchObject({ calls: 3, kept: 1 })
    expect(r.avScored).toBe(1)
    // the other story is untouched
    expect(allArticles(r.stories).filter((a) => a.sentimentBy === 'alphavantage')).toHaveLength(1)
  })

  it('unrelated Alpha Vantage articles do not become stories', async () => {
    const flood = Array.from({ length: 40 }, (_, i) => item(`Unrelated market chatter number ${i} about commodities`, `https://far.example/${i}`, { source: `Wire ${i % 4}`, ticker_sentiment: i % 2 ? about('AMD', '0.9') : about('NVDA', '0.1') }))
    const net = network({ guardian: [rssItem(NV_HEAD, 'https://guardian.example/nv')] }, () => ({ feed: flood }))
    const r = await run(net)
    expect(r.av).toMatchObject({ calls: 3, kept: 0 })
    expect(r.avScored).toBe(0)
    expect(r.extraOutlets).toEqual({})
    expect(allArticles(r.stories).some((a) => a.outlet.startsWith('av:'))).toBe(false)
    expect(allArticles(r.stories).some((a) => a.url.startsWith('https://far.example'))).toBe(false)
    expect(r.stories).toHaveLength(1)
  })

  it('an article about one of our tickers is kept even with no matching headline, as its own story from an unrated outlet', async () => {
    const net = network({ guardian: [rssItem('Markets steady ahead of the central bank decision', 'https://guardian.example/m')] }, (t) =>
      t === 'earnings' ? { feed: [item('Nvidia earnings preview: what to watch', 'https://benzinga.example/preview', { ticker_sentiment: about('NVDA', '0.95', '-0.4') })] } : { feed: [] },
    )
    const r = await run(net)
    expect(r.av?.kept).toBe(1)
    const story = r.stories.find((s) => s.articles.some((a) => a.url === 'https://benzinga.example/preview'))!
    expect(story.tickers).toContain('NVDA')
    expect(story.section).toBe('finance')
    expect(story.articles[0]).toMatchObject({ outlet: 'av:benzinga', sentiment: -0.4, sentimentLabel: 'Bearish', sentimentBy: 'alphavantage' })
    expect(r.extraOutlets).toEqual({ 'av:benzinga': 'Benzinga' })
    expect(r.avScored).toBe(1)
  })

  it('an article about the same event with a different URL joins that story, scored; our own article stays unscored', async () => {
    const net = network({ guardian: [rssItem(NV_HEAD, 'https://guardian.example/nv')] }, (t) =>
      t === 'financial_markets' ? { feed: [item(NV_SAME_EVENT, 'https://benzinga.example/nv-boss', { ticker_sentiment: [] })] } : { feed: [] },
    )
    const r = await run(net)
    expect(r.av?.kept).toBe(1)
    const nv = r.stories.find((s) => s.tickers.includes('NVDA'))!
    expect(nv.articles.map((a) => a.outlet).sort()).toEqual(['av:benzinga', 'guardian'])
    expect(nv.articles.find((a) => a.outlet === 'guardian')!.sentimentBy).toBeUndefined()
    expect(nv.articles.find((a) => a.outlet === 'av:benzinga')).toMatchObject({ sentimentBy: 'alphavantage', sentiment: 0.1 })
    expect(r.avScored).toBe(1)
  })

  it('avScored counts scored articles in finance stories once, even when two topics return the same article', async () => {
    const dup = { feed: [item('Nvidia surges on CEO return', 'https://guardian.example/nv', { ticker_sentiment: about('NVDA', '0.9') })] }
    const net = network({ guardian: [rssItem(NV_HEAD, 'https://guardian.example/nv'), rssItem('Nvidia unveils a new chip for data centres', 'https://guardian.example/chip')] }, (t) => (t === 'earnings' ? { feed: [] } : dup))
    const r = await run(net)
    expect(r.av?.calls).toBe(3)
    expect(r.avScored).toBe(1)
  })

  it('a story outside the finance column does not count toward avScored', async () => {
    const world = 'Cyclone Alfred leaves thousands without power along Queensland coast'
    const net = network({ guardian: [rssItem(world, 'https://guardian.example/cyclone')], bbc: [rssItem('Cyclone Alfred hits Queensland coast, thousands lose power', 'https://bbc.example/cyclone')] }, () => ({
      feed: [item('Cyclone Alfred', 'https://bbc.example/cyclone', { overall_sentiment_score: -0.3 })],
    }))
    const r = await run(net)
    const cyclone = r.stories.find((s) => s.articles.some((a) => a.url === 'https://bbc.example/cyclone'))!
    expect(cyclone.articles.find((a) => a.url === 'https://bbc.example/cyclone')!.sentimentBy).toBe('alphavantage')
    expect(cyclone.section).toBe('world')
    expect(r.avScored).toBe(0)
  })

  it('a refusal is reported in av.notes, makes one call, and leaves the stories unscored', async () => {
    const net = network({ guardian: [rssItem(NV_HEAD, 'https://guardian.example/nv')] }, () => ({ Information: LIMIT }))
    const r = await run(net)
    expect(net.avCalls()).toHaveLength(1)
    expect(r.av).toEqual({ calls: 1, notes: [`financial_markets: ${LIMIT}`], kept: 0 })
    expect(r.avScored).toBe(0)
    expect(r.stories).toHaveLength(1)
    expect(JSON.stringify(r.av)).not.toContain(KEY)
  })

  it('no key: Alpha Vantage is never called and av is null', async () => {
    const net = network({ guardian: [rssItem(NV_HEAD, 'https://guardian.example/nv')] })
    for (const avKey of [null, undefined, '']) {
      const r = await run(net, { avKey })
      expect(r.av).toBeNull()
      expect(r.avScored).toBe(0)
    }
    expect(net.avCalls()).toHaveLength(0)
  })

  it('scores from an earlier run are carried forward by URL when Alpha Vantage is not asked', async () => {
    const net = network({ guardian: [rssItem(NV_HEAD, 'https://guardian.example/nv')] }, () => ({ feed: [item('x', 'https://guardian.example/nv', { ticker_sentiment: about('NVDA', '0.9', '0.5') })] }))
    const first = await run(net)
    expect(first.avScored).toBe(1)
    const later = network({ guardian: [rssItem(NV_HEAD, 'https://guardian.example/nv')] })
    const second = await run(later, { avKey: null, previous: first.stories })
    expect(later.avCalls()).toHaveLength(0)
    expect(second.av).toBeNull()
    expect(second.avScored).toBe(1)
    expect(second.stories.find((s) => s.tickers.includes('NVDA'))!.articles[0]).toMatchObject({ sentiment: 0.5, sentimentBy: 'alphavantage' })
  })

  it('an Alpha Vantage-only article from an earlier run keeps its outlet name through extraOutlets', async () => {
    const net = network({ guardian: [] }, (t) => (t === 'earnings' ? { feed: [item('Nvidia earnings preview: what to watch', 'https://benzinga.example/preview', { ticker_sentiment: about('NVDA', '0.95') })] } : { feed: [] }))
    const first = await run(net, { outlets: [outlet('guardian', -0.3)] })
    expect(first.extraOutlets).toEqual({ 'av:benzinga': 'Benzinga' })
    const later = network({ guardian: [] })
    const second = await run(later, { outlets: [outlet('guardian', -0.3)], avKey: null, previous: first.stories, extraOutlets: first.extraOutlets })
    expect(second.extraOutlets).toEqual({ 'av:benzinga': 'Benzinga' })
    expect(second.avScored).toBe(1)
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

describe('fetchSentiment never saves the key', () => {
  it('replaces the key in an error message that happens to contain the URL', async () => {
    const key = 'SECRETKEY123'
    const f = (async (url: string) => {
      throw new Error(`request to ${url} failed`)
    }) as unknown as typeof fetch
    const r = await fetchSentiment(key, [], f, 0)
    expect(r.notes.length).toBe(AV_TOPICS.length)
    for (const n of r.notes) {
      expect(n).not.toContain(key)
      expect(n).toContain('[key]')
    }
  })
})

describe('fetchAll: extra feeds of an outlet', () => {
  // one fake fetch that answers each feed URL with its own items
  const byUrl = (feeds: Record<string, string[]>) =>
    (async (u: string | URL) => new Response(`<rss>${(feeds[String(u)] ?? []).join('')}</rss>`)) as unknown as typeof fetch

  const guardian = (extra: string[]) => outlet('guardian', -0.3, { feed: 'https://guardian.example/a', extraFeeds: extra })

  it('articles from the main feed and the extra feed both come back as that outlet', async () => {
    const f = byUrl({
      'https://guardian.example/a': [rssItem('Main feed story about rates', 'https://guardian.example/main')],
      'https://guardian.example/b': [rssItem('China page story about exports', 'https://guardian.example/china')],
    })
    const r = await fetchAll([guardian(['https://guardian.example/b'])], f)
    expect(r.articles.map((a) => a.url).sort()).toEqual(['https://guardian.example/china', 'https://guardian.example/main'])
    expect(r.articles.every((a) => a.outlet === 'guardian')).toBe(true)
  })

  it('an article URL present on both feeds appears once', async () => {
    const f = byUrl({
      'https://guardian.example/a': [rssItem('Shared story about rates', 'https://guardian.example/shared')],
      'https://guardian.example/b': [rssItem('Shared story about rates', 'https://guardian.example/shared')],
    })
    const r = await fetchAll([guardian(['https://guardian.example/b'])], f)
    expect(r.articles).toHaveLength(1)
    expect(r.articles[0].url).toBe('https://guardian.example/shared')
  })

  it('two feed results: the main feed under the outlet id, the extra feed as `${id}#1`', async () => {
    const f = byUrl({
      'https://guardian.example/a': [rssItem('Main feed story', 'https://guardian.example/main')],
      'https://guardian.example/b': [rssItem('China page story', 'https://guardian.example/china')],
    })
    const r = await fetchAll([guardian(['https://guardian.example/b'])], f)
    expect(r.feeds).toHaveLength(2)
    expect(r.feeds.map((x) => x.outlet)).toEqual(['guardian', 'guardian#1'])
    expect(r.feeds.every((x) => x.ok && x.count === 1)).toBe(true)
  })
})

describe('isHubPage: topic pages are not articles', () => {
  it('drops index and topic pages', () => {
    expect(isHubPage('Xi Jinping')).toBe(true)
    expect(isHubPage('China – All Content on this topic – Page 1 of 60')).toBe(true)
    expect(isHubPage('Taiwan receives 3 more delayed US fighter jets')).toBe(false)
    expect(isHubPage('Pandas head home')).toBe(false)
  })
})

// The hourly news job end to end, with fake feeds and a fake GitHub (no live calls).
import { describe, expect, it } from 'vitest'
import { avDue, avMeta, runNews } from '../../jobs/news'
import { MAX_OVERVIEWS } from '../../jobs/research'
import { AV_TOPICS } from '../../app/src/news/collect'
import type { Outlet, Story } from '../../app/src/news/core'
import { DataClient } from '../src/github'
import { validate } from '../src/validate'
import { FakeGithub } from './fakeGithub'
import seed from '../../jobs/news-outlets.json'

const NOW = new Date('2026-11-26T04:00:00Z') // Perth 12:00 on 26 Nov 2026
const HOUR = 3600_000
const item = (title: string, link: string, pub = 'Thu, 26 Nov 2026 03:00:00 GMT') => `<item><title>${title}</title><link>${link}</link><pubDate>${pub}</pubDate></item>`

describe('news job', () => {
  it('seeds outlets once, writes valid stories and meta, and reports a dead feed', async () => {
    const gh = new FakeGithub()
    gh.set('holdings/lots.json', [{ id: 'l1', ticker: 'NVDA', exchange: 'US', date: '2025-01-01', units: 1, price: 1, fees: 0, currency: 'USD', source: 'manual' }])
    gh.set('watchlist.json', [{ id: 'w-nvda', ticker: 'NVDA', name: 'NVIDIA', industry: 'ai-tech', listed: true, tier: 'major', note: null, source: 'SEC industry code' }])
    const asked: string[] = []
    const feeds = (async (url: string) => {
      const u = String(url)
      asked.push(u)
      if (u.includes('theguardian')) return new Response(`<rss>${item('Nvidia shares jump after Jensen Huang returns as chief executive', 'https://guardian.example/a')}</rss>`)
      if (u.includes('foxnews')) return new Response(`<rss>${item('Nvidia shares jump as Jensen Huang returns to chief executive role', 'https://fox.example/a')}</rss>`)
      if (u.includes('bbci')) return new Response(`<rss>${item('Nvidia shares jump after Jensen Huang returns as boss', 'https://bbc.example/a')}</rss>`)
      return new Response('down', { status: 503 })
    }) as unknown as typeof fetch
    const data = new DataClient({ token: 't', fetch: gh.fetch })
    await runNews(data, { now: NOW, fetch: feeds, log: () => {} })
    const outlets = gh.json<Outlet[]>('news/outlets.json')
    expect(outlets.length).toBe(seed.length) // every seed outlet (65 since the China tab, 18 Dec 2026)
    // free news only: the 18 paywalled outlets (NYT, AFR, WSJ, Reuters…) are listed but never fetched
    expect(asked.some((u) => /nytimes|afr\.com|wsj|reuters|bloomberg/.test(u))).toBe(false)
    const stories = gh.json<Story[]>('news/stories.json')
    const nv = stories.find((s) => s.tickers.includes('NVDA'))!
    expect(nv.articles.map((a) => a.outlet).sort()).toEqual(['bbc', 'fox', 'guardian-au'])
    expect(nv.section).toBe('finance')
    // Fox is a questionable source on MBFC, so this is not "Confirmed" yet (Guardian left of centre, BBC centre)
    expect(nv.badges).not.toContain('Confirmed')
    const meta = gh.json<{ feeds: { ok: boolean; outlet: string }[]; sentiment: string }>('news/meta.json')
    // 47 free outlets + 5 extra China feeds (BBC, Guardian, ABC, France 24, AP) since 18 Dec 2026
    expect(meta.feeds.length).toBe(52)
    // only the Guardian, Fox and BBC answer here, each Guardian and BBC feed counted (their China pages too)
    expect(meta.feeds.filter((f) => f.ok).map((f) => f.outlet).sort()).toEqual(['bbc', 'bbc#1', 'fox', 'guardian-au', 'guardian-au#1'])
    expect(meta.sentiment).toBe('none')
    // every run also replans reminders/queue.json (so the timer's file is never ~2 h stale)
    expect(gh.json<{ v: number; items: unknown[] }>('reminders/queue.json')).toMatchObject({ v: 1, items: [] })
    // a morning run (05:00 to 13:00 Perth) also makes the page for the morning message (J051)
    expect(gh.json<{ day: string; markets: { mine: unknown }[] }>('morning/brief.json')).toMatchObject({ day: '2026-11-26', markets: [{ mine: { how: 'hold', tickers: ['NVDA'] } }] })
    // second run with most feeds down: the last good stories are kept, and meta says stale
    const before = gh.files.get('news/stories.json')
    const r = await runNews(data, { now: NOW, fetch: feeds, log: () => {} })
    expect(r.partial).toBe(true)
    expect(gh.files.get('news/stories.json')).toBe(before)
    expect(gh.json<{ stale: boolean }>('news/meta.json').stale).toBe(true)
    // third identical run: nothing changed, so nothing written
    const writes = gh.writes
    await runNews(data, { now: NOW, fetch: feeds, log: () => {} })
    expect(gh.writes - writes).toBe(0)
  })
})

// ---------- Alpha Vantage: at most 2 good runs and 3 attempts a Perth day, 5 h apart ----------
const LIMIT = 'Thank you for using Alpha Vantage! Our standard API rate limit is 25 requests per day.'
const KEY = 'k-secret-123'

interface Meta {
  built: string
  tried?: string
  feeds: { outlet: string; ok: boolean; count: number }[]
  sentiment?: string
  avDate?: string | null
  avRuns?: number
  avTries?: number
  avAt?: string | null
  avNote?: string | null
  avScored?: number
}

// one Alpha Vantage article per topic, all about NVDA (so each is kept) and all different events
const HEADLINES: Record<string, string> = {
  financial_markets: 'Nvidia leads chip stocks higher on Wall Street',
  economy_macro: 'Nvidia suppliers feel the pinch as tariffs bite',
  earnings: 'Nvidia earnings preview: what analysts expect',
}
const goodFeed = (topic: string) => ({
  feed: [{ title: HEADLINES[topic], url: `https://benzinga.example/${topic}`, time_published: '20261126T030000', source: 'Benzinga', overall_sentiment_score: 0.2, ticker_sentiment: [{ ticker: 'NVDA', relevance_score: '0.9', ticker_sentiment_score: '0.41' }] }],
})

/** Fake feeds (one article each) plus a fake Alpha Vantage: `av(topic, nth call)` answers each call. */
function world(av: (topic: string, n: number) => object | Response | Error, pub = 'Thu, 26 Nov 2026 03:00:00 GMT') {
  const avUrls: string[] = []
  const f = (async (url: string | URL) => {
    const u = String(url)
    if (u.includes('alphavantage.co')) {
      avUrls.push(u)
      const b = av(new URL(u).searchParams.get('topics') ?? '', avUrls.length)
      if (b instanceof Error) throw b
      return b instanceof Response ? b : new Response(JSON.stringify(b))
    }
    return new Response(`<rss>${item('Markets steady as investors await central bank decision', `https://x.example/${encodeURIComponent(u)}`, pub)}</rss>`)
  }) as unknown as typeof fetch
  return { f, avUrls, topics: () => avUrls.map((u) => new URL(u).searchParams.get('topics')) }
}

function setup() {
  const gh = new FakeGithub()
  gh.set('holdings/lots.json', [{ id: 'l1', ticker: 'NVDA', exchange: 'US', date: '2025-01-01', units: 1, price: 1, fees: 0, currency: 'USD', source: 'manual' }])
  return { gh, data: new DataClient({ token: 't', fetch: gh.fetch }) }
}
const go = (data: DataClient, w: ReturnType<typeof world>, now: Date, avKey: string | null = KEY) => runNews(data, { now, fetch: w.f, avKey, log: () => {}, avPauseMs: 0 })
const metaOf = (gh: FakeGithub) => gh.json<Meta>('news/meta.json')

describe('Alpha Vantage in the news job: twice a Perth day', () => {
  it('1st run asks 3 topics; the next hour asks nothing; 5 h later asks again; a 3rd good run that day does not; the next Perth day starts over', async () => {
    const { gh, data } = setup()
    const w = world(goodFeed)

    // 1st run: 3 calls, one topic each, in order
    await go(data, w, NOW)
    expect(w.topics()).toEqual(['financial_markets', 'economy_macro', 'earnings'])
    expect(w.avUrls.every((u) => u.includes('limit=1000') && u.includes('sort=LATEST') && !/topics=[^&]*,/.test(u))).toBe(true)
    expect(metaOf(gh)).toMatchObject({ sentiment: 'alphavantage', avDate: '2026-11-26', avRuns: 1, avTries: 1, avAt: NOW.toISOString(), avNote: null, avScored: 3 })
    expect(gh.json<Story[]>('news/stories.json').flatMap((s) => s.articles).filter((a) => a.sentimentBy === 'alphavantage')).toHaveLength(3)

    // an hour later: not due, no calls, and the earlier scores are still on the stories
    await go(data, w, new Date(NOW.getTime() + 1 * HOUR))
    expect(w.avUrls).toHaveLength(3)
    expect(metaOf(gh)).toMatchObject({ avRuns: 1, avTries: 1, avAt: NOW.toISOString() })
    expect(gh.json<Story[]>('news/stories.json').flatMap((s) => s.articles).filter((a) => a.sentimentBy === 'alphavantage')).toHaveLength(3)

    // just under 5 h: still not due
    await go(data, w, new Date(NOW.getTime() + 5 * HOUR - 60_000))
    expect(w.avUrls).toHaveLength(3)

    // 5 h after the first run: 3 more calls (the second of the day)
    const second = new Date(NOW.getTime() + 5 * HOUR)
    await go(data, w, second)
    expect(w.avUrls).toHaveLength(6)
    expect(w.topics().slice(3)).toEqual(['financial_markets', 'economy_macro', 'earnings'])
    expect(metaOf(gh)).toMatchObject({ avDate: '2026-11-26', avRuns: 2, avTries: 2, avAt: second.toISOString(), avNote: null })

    // 10 h after the first run is Perth 22:00, still 26 Nov: two good runs are the limit
    await go(data, w, new Date(NOW.getTime() + 10 * HOUR))
    expect(w.avUrls).toHaveLength(6)
    expect(metaOf(gh)).toMatchObject({ avRuns: 2, avTries: 2 })

    // next Perth day (Perth 12:00 on 27 Nov): the count starts again
    const nextDay = new Date(NOW.getTime() + 24 * HOUR)
    await go(data, w, nextDay)
    expect(w.avUrls).toHaveLength(9)
    expect(metaOf(gh)).toMatchObject({ avDate: '2026-11-27', avRuns: 1, avTries: 1, avAt: nextDay.toISOString() })
  })

  it('the day is the Perth day, not the UTC day: a run after Perth midnight (same UTC day) starts a new count', async () => {
    const { gh, data } = setup()
    const w = world(goodFeed)
    await go(data, w, new Date('2026-11-26T13:00:00Z')) // Perth 21:00 on 26 Nov
    expect(metaOf(gh)).toMatchObject({ avDate: '2026-11-26', avRuns: 1, avTries: 1 })
    await go(data, w, new Date('2026-11-26T14:00:00Z')) // Perth 22:00, same day, 1 h later: not due
    expect(w.avUrls).toHaveLength(3)
    // Perth 00:30 on 27 Nov is only 3.5 h after the last call, but it is a new Perth day (still 26 Nov in UTC)
    await go(data, w, new Date('2026-11-26T16:30:00Z'))
    expect(w.avUrls).toHaveLength(6)
    expect(metaOf(gh)).toMatchObject({ avDate: '2026-11-27', avRuns: 1, avTries: 1 })
  })

  // KNOWN BUG (jobs/news.ts, the `if (!prevMeta || old || ...)` line in runNews): meta.json is saved only when
  // avTries changed, but the first call of a new Perth day also gives avTries 1, the same number the day before
  // ended on. If the last meta write was under 2 h ago, the new day is not saved, the next run still sees
  // yesterday's avDate and calls Alpha Vantage again. (The real schedule has an 8 h night gap, so it is masked;
  // a manual or Mac run near midnight shows it.) Delete `.fails` once the check also compares avDate/avAt.
  it('the first call of a new Perth day is saved to meta.json even when the try count did not change', async () => {
    const { gh, data } = setup()
    const w = world(goodFeed)
    await go(data, w, new Date('2026-11-26T15:30:00Z')) // Perth 23:30 on 26 Nov
    await go(data, w, new Date('2026-11-26T16:10:00Z')) // Perth 00:10 on 27 Nov, 40 minutes later: calls Alpha Vantage
    expect(w.avUrls).toHaveLength(6)
    expect(metaOf(gh)).toMatchObject({ avDate: '2026-11-27', avRuns: 1, avTries: 1 })
  })

  it('a refusal counts as a try but not as a run, stops after one call, and is retried at most 3 times a day', async () => {
    const { gh, data } = setup()
    const start = new Date('2026-11-25T22:00:00Z') // Perth 06:00 on 26 Nov, so three tries 5 h apart fit in the day
    const refused = world(() => ({ Information: LIMIT }), 'Wed, 25 Nov 2026 20:00:00 GMT') // articles older than "now", so none are dropped as future-dated

    await go(data, refused, start)
    expect(refused.topics()).toEqual(['financial_markets']) // the refusal stops the other two
    expect(metaOf(gh)).toMatchObject({ avDate: '2026-11-26', avRuns: 0, avTries: 1, avAt: start.toISOString(), avScored: 0 })
    expect(metaOf(gh).avNote).toBe(`financial_markets: ${LIMIT}`)

    await go(data, refused, new Date(start.getTime() + 4 * HOUR)) // too soon
    expect(refused.avUrls).toHaveLength(1)

    await go(data, refused, new Date(start.getTime() + 5 * HOUR))
    expect(refused.avUrls).toHaveLength(2)
    expect(metaOf(gh)).toMatchObject({ avRuns: 0, avTries: 2 })

    await go(data, refused, new Date(start.getTime() + 10 * HOUR))
    expect(refused.avUrls).toHaveLength(3)
    expect(metaOf(gh)).toMatchObject({ avRuns: 0, avTries: 3 })

    // a 4th try 5 h later is still the same Perth day (21:00): not allowed
    await go(data, refused, new Date(start.getTime() + 15 * HOUR))
    expect(refused.avUrls).toHaveLength(3)
    // and the note from the last real try is still on the meta file after the quiet run
    expect(metaOf(gh)).toMatchObject({ avTries: 3 })
    expect(metaOf(gh).avNote).toBe(`financial_markets: ${LIMIT}`)

    // next Perth day: allowed again
    await go(data, refused, new Date(start.getTime() + 24 * HOUR))
    expect(refused.avUrls).toHaveLength(4)
    expect(metaOf(gh)).toMatchObject({ avDate: '2026-11-27', avRuns: 0, avTries: 1 })
  })

  it('a refused first try does not use up the day: a good run 5 h later counts', async () => {
    const { gh, data } = setup()
    const w = world((topic, n) => (n === 1 ? { Information: LIMIT } : goodFeed(topic)))
    await go(data, w, NOW)
    expect(metaOf(gh)).toMatchObject({ avRuns: 0, avTries: 1 })
    await go(data, w, new Date(NOW.getTime() + 5 * HOUR))
    expect(w.topics()).toEqual(['financial_markets', 'financial_markets', 'economy_macro', 'earnings'])
    expect(metaOf(gh)).toMatchObject({ avRuns: 1, avTries: 2, avNote: null, avScored: 3 })
  })

  it('meta.json carries Alpha Vantage\'s own words and passes the schema; the key is never written anywhere', async () => {
    const { gh, data } = setup()
    const w = world(() => ({ Information: LIMIT }))
    await go(data, w, NOW) // runNews itself validates before it saves; this would throw if the schema refused the new fields
    const meta = metaOf(gh)
    expect(meta.avNote).toContain('rate limit')
    expect(validate('news/meta.json', meta)).toBeNull()
    for (const text of gh.files.values()) expect(text).not.toContain(KEY)
  })

  it('"0 articles" from every topic is noted per topic, is not a good run, and the file still validates', async () => {
    const { gh, data } = setup()
    const w = world(() => ({ feed: [] }))
    await go(data, w, NOW)
    expect(w.avUrls).toHaveLength(3) // nothing refused, so all three topics were asked
    const meta = metaOf(gh)
    expect(meta).toMatchObject({ avRuns: 0, avTries: 1, avScored: 0 })
    expect(meta.avNote).toBe('financial_markets: 0 articles | economy_macro: 0 articles | earnings: 0 articles')
    expect(validate('news/meta.json', meta)).toBeNull()
  })

  it('no key: no calls, sentiment "none", and a plain note that the key is not set', async () => {
    const { gh, data } = setup()
    const w = world(goodFeed)
    await go(data, w, NOW, null)
    expect(w.avUrls).toHaveLength(0)
    const meta = metaOf(gh)
    expect(meta).toMatchObject({ sentiment: 'none', avRuns: 0, avTries: 0, avNote: 'no ALPHAVANTAGE_API_KEY on GitHub', avScored: 0 })
    expect(validate('news/meta.json', meta)).toBeNull()
  })

  it('the news job and the research job together stay inside the free key\'s 25 calls a day', () => {
    const worstNews = 3 /* tries */ * AV_TOPICS.length // 2 good runs + 1 try where nothing was refused but nothing came back
    expect(MAX_OVERVIEWS).toBe(15)
    expect(worstNews + 1 /* earnings calendar */ + MAX_OVERVIEWS).toBeLessThanOrEqual(25)
  })
})

describe('avDue', () => {
  const m = (o: Partial<Meta> = {}) => ({ built: NOW.toISOString(), feeds: [], ...o })
  const day = '2026-11-26'
  const at = (h: number) => new Date(NOW.getTime() + h * HOUR)

  it('is due with no meta, or a meta from another Perth day (whatever the counts)', () => {
    expect(avDue(null, day, NOW)).toBe(true)
    expect(avDue(undefined, day, NOW)).toBe(true)
    expect(avDue(m(), day, NOW)).toBe(true) // never called
    expect(avDue(m({ avDate: '2026-11-25', avRuns: 2, avTries: 3, avAt: at(-1).toISOString() }), day, NOW)).toBe(true)
  })

  it('is not due once there have been 2 good runs or 3 tries that day, however long ago', () => {
    expect(avDue(m({ avDate: day, avRuns: 2, avTries: 2, avAt: at(-20).toISOString() }), day, NOW)).toBe(false)
    expect(avDue(m({ avDate: day, avRuns: 0, avTries: 3, avAt: at(-20).toISOString() }), day, NOW)).toBe(false)
    expect(avDue(m({ avDate: day, avRuns: 1, avTries: 2, avAt: at(-20).toISOString() }), day, NOW)).toBe(true)
  })

  it('needs 5 hours since the last try', () => {
    const prev = m({ avDate: day, avRuns: 1, avTries: 1, avAt: NOW.toISOString() })
    expect(avDue(prev, day, at(0))).toBe(false)
    expect(avDue(prev, day, at(4.99))).toBe(false)
    expect(avDue(prev, day, at(5))).toBe(true)
    expect(avDue(prev, day, at(9))).toBe(true)
  })

  it('same day with no time recorded is due; an older meta without the new counts counts as one run and one try', () => {
    expect(avDue(m({ avDate: day, avRuns: 1, avTries: 1, avAt: null }), day, NOW)).toBe(true)
    expect(avDue(m({ avDate: day }), day, NOW)).toBe(true) // written by the old once-a-day job
    expect(avDue(m({ avDate: day, avRuns: 2 }), day, NOW)).toBe(false)
  })
})

describe('avMeta', () => {
  const m = (o: Partial<Meta> = {}) => ({ built: NOW.toISOString(), feeds: [], ...o })
  const day = '2026-11-26'
  const good = { calls: 3, notes: [] as string[], kept: 4 }

  it('a good first run: 1 run, 1 try, the time, no note, the scored count', () => {
    expect(avMeta(null, good, day, NOW, true, 5)).toEqual({ avDate: day, avRuns: 1, avTries: 1, avAt: NOW.toISOString(), avNote: null, avScored: 5 })
  })

  it('a second good run the same day adds to both counts; a new day starts again from zero', () => {
    const prev = m({ avDate: day, avRuns: 1, avTries: 1, avAt: '2026-11-26T00:00:00.000Z' })
    expect(avMeta(prev, good, day, NOW, true, 2)).toMatchObject({ avDate: day, avRuns: 2, avTries: 2, avAt: NOW.toISOString() })
    const old = m({ avDate: '2026-11-25', avRuns: 2, avTries: 3, avAt: '2026-11-25T08:00:00.000Z', avNote: 'old problem' })
    expect(avMeta(old, good, day, NOW, true)).toEqual({ avDate: day, avRuns: 1, avTries: 1, avAt: NOW.toISOString(), avNote: null, avScored: 0 })
  })

  it('a refusal is not a run but is a try, and its words become the note', () => {
    const r = avMeta(null, { calls: 1, notes: [`financial_markets: ${LIMIT}`], kept: 0 }, day, NOW, true, 0)
    expect(r).toMatchObject({ avRuns: 0, avTries: 1, avAt: NOW.toISOString(), avNote: `financial_markets: ${LIMIT}` })
    // after a good run the same day: runs stay at 1, tries go to 2
    const after = avMeta(m({ avDate: day, avRuns: 1, avTries: 1, avAt: '2026-11-26T00:00:00.000Z' }), { calls: 1, notes: ['financial_markets: rate limit'], kept: 0 }, day, NOW, true, 3)
    expect(after).toMatchObject({ avRuns: 1, avTries: 2, avNote: 'financial_markets: rate limit', avScored: 3 })
  })

  it('every topic empty: not a run, the notes joined with " | "', () => {
    const notes = ['financial_markets: 0 articles', 'economy_macro: 0 articles', 'earnings: 0 articles']
    expect(avMeta(null, { calls: 3, notes, kept: 0 }, day, NOW, true)).toMatchObject({ avRuns: 0, avTries: 1, avNote: notes.join(' | ') })
  })

  it('some articles kept despite a note on one topic: still a run, and no note', () => {
    expect(avMeta(null, { calls: 3, notes: ['earnings: 0 articles'], kept: 2 }, day, NOW, true)).toMatchObject({ avRuns: 1, avTries: 1, avNote: null })
  })

  it('articles came back (no notes) but none matched our news: still a run, no note', () => {
    expect(avMeta(null, { calls: 3, notes: [], kept: 0 }, day, NOW, true)).toMatchObject({ avRuns: 1, avTries: 1, avNote: null })
  })

  it('no calls at all and no words: a try with a plain note', () => {
    expect(avMeta(null, { calls: 0, notes: [], kept: 0 }, day, NOW, true)).toMatchObject({ avRuns: 0, avTries: 1, avNote: 'no articles matched Jarvis news' })
  })

  it('a long note is cut to 300 characters (the schema allows 400)', () => {
    const r = avMeta(null, { calls: 3, notes: ['a'.repeat(200), 'b'.repeat(200), 'c'.repeat(200)], kept: 0 }, day, NOW, true)
    expect(r.avNote).toHaveLength(300)
    expect(validate('news/meta.json', { built: NOW.toISOString(), feeds: [], ...r })).toBeNull()
  })

  it('no key: counts and date are left alone, the note says the key is not set, the scored count still updates', () => {
    expect(avMeta(null, null, day, NOW, false, 0)).toEqual({ avDate: null, avRuns: 0, avTries: 0, avAt: null, avNote: 'no ALPHAVANTAGE_API_KEY on GitHub', avScored: 0 })
    const prev = m({ avDate: day, avRuns: 1, avTries: 2, avAt: '2026-11-26T00:00:00.000Z', avNote: 'old' })
    expect(avMeta(prev, null, day, NOW, false, 4)).toEqual({ avDate: day, avRuns: 1, avTries: 2, avAt: '2026-11-26T00:00:00.000Z', avNote: 'no ALPHAVANTAGE_API_KEY on GitHub', avScored: 4 })
    // even if a result were passed, no key means nothing was called
    expect(avMeta(null, good, day, NOW, false).avTries).toBe(0)
  })

  it('key but not asked this run (not due): everything is kept as it was, the scored count updates', () => {
    const prev = m({ avDate: day, avRuns: 1, avTries: 2, avAt: '2026-11-26T00:00:00.000Z', avNote: 'financial_markets: rate limit' })
    expect(avMeta(prev, null, day, NOW, true, 7)).toEqual({ avDate: day, avRuns: 1, avTries: 2, avAt: '2026-11-26T00:00:00.000Z', avNote: 'financial_markets: rate limit', avScored: 7 })
  })

  it('an older meta without the counts is read as one run and one try', () => {
    expect(avMeta(m({ avDate: day }), good, day, NOW, true)).toMatchObject({ avRuns: 2, avTries: 2 })
    expect(avMeta(m({ avDate: day }), { calls: 1, notes: ['x: rate limit'], kept: 0 }, day, NOW, true)).toMatchObject({ avRuns: 1, avTries: 2 })
  })

  it('every shape it returns passes the meta schema', () => {
    const shapes = [
      avMeta(null, good, day, NOW, true, 3),
      avMeta(null, { calls: 1, notes: [LIMIT], kept: 0 }, day, NOW, true),
      avMeta(null, null, day, NOW, false),
      avMeta(m({ avDate: day, avRuns: 1, avTries: 1, avAt: NOW.toISOString() }), null, day, NOW, true, 1),
    ]
    for (const s of shapes) expect(validate('news/meta.json', { built: NOW.toISOString(), feeds: [], ...s })).toBeNull()
  })

  it('the schema refuses nonsense in the new fields', () => {
    const base = { built: NOW.toISOString(), feeds: [] }
    expect(validate('news/meta.json', { ...base, avRuns: -1 })).not.toBeNull()
    expect(validate('news/meta.json', { ...base, avTries: 1.5 })).not.toBeNull()
    expect(validate('news/meta.json', { ...base, avScored: -2 })).not.toBeNull()
    expect(validate('news/meta.json', { ...base, avAt: 'yesterday' })).not.toBeNull()
    expect(validate('news/meta.json', { ...base, avNote: 'x'.repeat(401) })).not.toBeNull()
    expect(validate('news/meta.json', { ...base, avNote: 'x'.repeat(400), avAt: null })).toBeNull()
  })
})

describe('runNews: most feeds down', () => {
  it('counts the Alpha Vantage call as a try, not a run, because the matched scores were not saved', async () => {
    const gh = new FakeGithub()
    gh.set('holdings/lots.json', [])
    gh.set('watchlist.json', [])
    gh.set('news/stories.json', [{ id: 's1', title: 'Old', section: 'finance', regions: ['US'], topic: 'economy', articles: [{ outlet: 'bbc', url: 'https://bbc.example/old', time: '2026-11-26T01:00:00Z', headline: 'Old story' }], badges: [], tickers: [], first: '2026-11-26T01:00:00Z', last: '2026-11-26T01:00:00Z', score: 3 }])
    const f = (async (url: string) => {
      if (String(url).includes('alphavantage')) return new Response(JSON.stringify({ feed: [] }))
      return new Response('down', { status: 503 })
    }) as unknown as typeof fetch
    const data = new DataClient({ token: 't', fetch: gh.fetch })
    const r = await runNews(data, { now: NOW, fetch: f, log: () => {}, avKey: 'k', avPauseMs: 0 })
    expect(r.partial).toBe(true)
    const meta = gh.json<{ avRuns: number; avTries: number; avNote: string | null }>('news/meta.json')
    expect(meta.avTries).toBe(1)
    expect(meta.avRuns).toBe(0)
    expect(meta.avNote).toMatch(/feeds were down/)
  })
})

describe('avDue: Alpha Vantage says the news feed is premium', () => {
  it('waits a week before trying again, instead of spending calls every day', () => {
    const prev = { built: NOW.toISOString(), feeds: [], avDate: '2026-11-25', avRuns: 0, avTries: 1, avAt: '2026-11-25T00:00:00Z', avNote: 'financial_markets: Thank you for using Alpha Vantage! This is a premium endpoint.' }
    expect(avDue(prev, '2026-11-26', NOW)).toBe(false)
    expect(avDue(prev, '2026-12-02', new Date('2026-12-02T01:00:00Z'))).toBe(true)
  })
})

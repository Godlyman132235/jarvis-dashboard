// Fetch every outlet feed (plain code) and, if a free Alpha Vantage key is set, add its
// bearish↔bullish scores. Used by the hourly job (jobs/news.ts) and the Mac dev server.
import { buildStories, neutralPick, parseFeed, sentimentLabel, unratedOutlet, type Article, type Outlet, type Story, type WatchName } from './core'
import { isPaywalled } from './paywall'
export { unratedOutlet }

const UA = 'Mozilla/5.0 (compatible; jarvis-news/1.0; personal reader)'

export interface FeedResult {
  outlet: string
  ok: boolean
  count: number
  error?: string
}

async function fetchFeed(o: Outlet, f: typeof fetch): Promise<{ arts: Article[]; res: FeedResult }> {
  try {
    const r = await f(o.feed, { headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/atom+xml, text/xml, */*' }, signal: AbortSignal.timeout(20_000) })
    if (!r.ok) return { arts: [], res: { outlet: o.id, ok: false, count: 0, error: `HTTP ${r.status}` } }
    const arts = parseFeed(await r.text(), o)
    return { arts, res: { outlet: o.id, ok: arts.length > 0, count: arts.length, error: arts.length ? undefined : 'no items' } }
  } catch (e) {
    return { arts: [], res: { outlet: o.id, ok: false, count: 0, error: (e as Error).message } }
  }
}

/** All feeds, a few at a time (polite, and avoids connection limits). */
export async function fetchAll(outlets: Outlet[], f: typeof fetch = fetch, concurrency = 4): Promise<{ articles: Article[]; feeds: FeedResult[] }> {
  const queue = [...outlets]
  const articles: Article[] = []
  const feeds: FeedResult[] = []
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      for (let o = queue.shift(); o; o = queue.shift()) {
        const { arts, res } = await fetchFeed(o, f)
        articles.push(...arts)
        feeds.push(res)
      }
    }),
  )
  // stable order whatever finished first, so an unchanged run writes nothing
  articles.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : a.url < b.url ? -1 : 1))
  feeds.sort((a, b) => (a.outlet < b.outlet ? -1 : 1))
  return { articles, feeds }
}

// ---------- Alpha Vantage NEWS_SENTIMENT (free key, ~25 calls a day) ----------
interface AvItem {
  title: string
  url: string
  time_published: string // 20261126T043000
  source: string
  overall_sentiment_score: number
  ticker_sentiment?: { ticker: string; relevance_score: string; ticker_sentiment_score: string }[]
}

const avTime = (t: string) => {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?/.exec(t)
  return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] ?? '00'}Z` : null
}

/**
 * Alpha Vantage feed → finance articles with a score. When the article is about one of our tickers,
 * the per-ticker score is used (more specific than the overall one).
 */
export function avArticles(json: { feed?: AvItem[] }, watch: WatchName[]): (Article & { outletName: string })[] {
  const ours = new Map(watch.map((w) => [w.ticker.replace(/\.AX$/i, '').toUpperCase(), w.ticker]))
  const out: (Article & { outletName: string })[] = []
  for (const it of json.feed ?? []) {
    const time = avTime(it.time_published)
    if (!time || !/^https?:\/\//.test(it.url) || !it.title) continue
    const mine = (it.ticker_sentiment ?? []).filter((t) => ours.has(t.ticker.toUpperCase())).sort((a, b) => Number(b.relevance_score) - Number(a.relevance_score))[0]
    const score = mine ? Number(mine.ticker_sentiment_score) : Number(it.overall_sentiment_score)
    if (!Number.isFinite(score)) continue
    out.push({
      outlet: `av:${it.source.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      outletName: it.source,
      url: it.url,
      time,
      headline: it.title,
      description: null,
      opinion: false,
      sentiment: Math.max(-1, Math.min(1, Math.round(score * 1000) / 1000)),
      sentimentLabel: sentimentLabel(score),
      sentimentBy: 'alphavantage',
    })
  }
  return out
}

export async function fetchSentiment(key: string, watch: WatchName[], f: typeof fetch = fetch): Promise<(Article & { outletName: string })[]> {
  // one batched call for listed tickers (US symbols only), one for macro topics: 2 of the ~25 daily calls
  const us = watch.map((w) => w.ticker).filter((t) => /^[A-Z.-]{1,6}$/.test(t) && !t.endsWith('.AX')).slice(0, 30)
  const urls = [
    us.length ? `https://www.alphavantage.co/query?function=NEWS_SENTIMENT&tickers=${us.join(',')}&limit=200&apikey=${encodeURIComponent(key)}` : null,
    `https://www.alphavantage.co/query?function=NEWS_SENTIMENT&topics=economy_macro,financial_markets&limit=200&apikey=${encodeURIComponent(key)}`,
  ].filter(Boolean) as string[]
  const out: (Article & { outletName: string })[] = []
  for (const u of urls) {
    try {
      const j = (await (await f(u, { signal: AbortSignal.timeout(30_000) })).json()) as { feed?: AvItem[] }
      out.push(...avArticles(j, watch))
    } catch {
      /* out of calls or down: cards show "No score yet" */
    }
  }
  return out
}

export interface Collected {
  stories: Story[]
  feeds: FeedResult[]
  built: string
  /** outlets only known through Alpha Vantage (not rated): id → name */
  extraOutlets: Record<string, string>
}

export async function collect(o: { outlets: Outlet[]; watch: WatchName[]; held: string[]; previous?: Story[]; avKey?: string | null; now?: Date; fetch?: typeof fetch; extraOutlets?: Record<string, string> }): Promise<Collected & { avCalled: boolean }> {
  const now = o.now ?? new Date()
  // free news only: paywalled outlets are not fetched, and paid-only pages are dropped (paywall.ts)
  const fetched = await fetchAll(o.outlets.filter((x) => !isPaywalled(x.url)), o.fetch)
  const feeds = fetched.feeds
  const articles = fetched.articles.filter((a) => !isPaywalled(a.url))
  const extraOutlets: Record<string, string> = {}
  // Alpha Vantage allows ~25 calls a day: it is called only when the job passes a key (once a day),
  // and earlier scores are carried forward from the previous stories by URL.
  const carried = (o.previous ?? []).flatMap((s) => s.articles).filter((a) => a.sentimentBy === 'alphavantage')
  const scored: (Article & { outletName?: string })[] = carried.map((a) => ({ ...a, outletName: o.extraOutlets?.[a.outlet] }))
  if (o.avKey) scored.push(...(await fetchSentiment(o.avKey, o.watch, o.fetch)))
  {
    const byUrl = new Map(articles.map((a) => [a.url, a]))
    for (const s of scored) {
      if (isPaywalled(s.url)) continue
      const same = byUrl.get(s.url)
      if (same) Object.assign(same, { sentiment: s.sentiment, sentimentLabel: s.sentimentLabel, sentimentBy: s.sentimentBy })
      else {
        if (s.outlet.startsWith('av:')) extraOutlets[s.outlet] = s.outletName ?? s.outlet.slice(3)
        const { outletName: _n, ...a } = s
        articles.push(a)
        byUrl.set(a.url, a)
      }
    }
  }
  const outlets = [...o.outlets, ...Object.entries(extraOutlets).map(([id, name]) => unratedOutlet(id, name))]
  const stories = buildStories({ articles, outlets, watch: o.watch, held: o.held, previous: o.previous, now }).slice(0, 220)
  // keep the file small: one description per story, from the most central non-opinion outlet
  const omap = new Map(outlets.map((x) => [x.id, x]))
  for (const s of stories) {
    const keep = neutralPick(s.articles, omap, (a) => !!a.description)
    s.articles = s.articles.map((a) => (a === keep ? a : { ...a, description: undefined }))
  }
  return { stories, feeds, built: now.toISOString(), extraOutlets, avCalled: !!o.avKey }
}

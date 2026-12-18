// Fetch every outlet feed (plain code) and, if a free Alpha Vantage key is set, add its
// bearish↔bullish scores. Used by the hourly job (jobs/news.ts) and the Mac dev server.
import { buildStories, neutralPick, parseFeed, sameStory, sentimentLabel, tokens, unratedOutlet, type Article, type Outlet, type Read, type Story, type WatchName } from './core'
import { isPaywalled } from './paywall'
import { placeStory, type WherePlace } from './where'
export { unratedOutlet }

// a plain name, not a browser look-alike: the Guardian refuses "Mozilla/5.0 (compatible…)" with 403 (18 Dec 2026)
const UA = 'jarvis-dashboard personal-research-tool (news job)'

export interface FeedResult {
  outlet: string
  ok: boolean
  count: number
  error?: string
}

/** A topic or index page that came through a feed as if it were an article ("Xi Jinping", "China – All Content on this topic – Page 1 of 60"). */
export const isHubPage = (headline: string): boolean =>
  /\ball content on this topic\b|\bpage \d+ of \d+\b/i.test(headline) || headline.trim().split(/\s+/).length <= 2

async function fetchFeed(o: Outlet, f: typeof fetch, feed: string = o.feed): Promise<{ arts: Article[]; res: FeedResult }> {
  try {
    const r = await f(feed, { headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/atom+xml, text/xml, */*' }, signal: AbortSignal.timeout(20_000) })
    if (!r.ok) return { arts: [], res: { outlet: o.id, ok: false, count: 0, error: `HTTP ${r.status}` } }
    const arts = parseFeed(await r.text(), o)
    return { arts, res: { outlet: o.id, ok: arts.length > 0, count: arts.length, error: arts.length ? undefined : 'no items' } }
  } catch (e) {
    return { arts: [], res: { outlet: o.id, ok: false, count: 0, error: (e as Error).message } }
  }
}

/** All feeds, a few at a time (polite, and avoids connection limits). */
export async function fetchAll(outlets: Outlet[], f: typeof fetch = fetch, concurrency = 4): Promise<{ articles: Article[]; feeds: FeedResult[] }> {
  // an outlet's extra feeds (its China page…) are fetched too; their articles still count as that outlet
  const queue = outlets.flatMap((o) => [o.feed, ...(o.extraFeeds ?? [])].map((feed, i) => ({ o, feed, i })))
  const articles: Article[] = []
  const feeds: FeedResult[] = []
  const seen = new Set<string>()
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      for (let q = queue.shift(); q; q = queue.shift()) {
        const { arts, res } = await fetchFeed(q.o, f, q.feed)
        for (const a of arts) if (!seen.has(a.url)) (seen.add(a.url), articles.push(a)) // one story on two feeds counts once
        feeds.push(q.i ? { ...res, outlet: `${q.o.id}#${q.i}` } : res)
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

export type AvArticle = Article & { outletName: string; /** mentions one of our tickers (relevance >= 0.3) */ ours: boolean }

/**
 * Alpha Vantage feed → finance articles with a score. When the article is about one of our tickers,
 * the per-ticker score is used (more specific than the overall one).
 */
export function avArticles(json: { feed?: AvItem[] }, watch: WatchName[]): AvArticle[] {
  const ours = new Map(watch.map((w) => [w.ticker.replace(/\.AX$/i, '').toUpperCase(), w.ticker]))
  const out: AvArticle[] = []
  for (const it of json.feed ?? []) {
    const time = avTime(it.time_published)
    if (!time || !/^https?:\/\//.test(it.url) || !it.title) continue
    const mine = (it.ticker_sentiment ?? []).filter((t) => ours.has(t.ticker.toUpperCase())).sort((a, b) => Number(b.relevance_score) - Number(a.relevance_score))[0]
    const score = mine ? Number(mine.ticker_sentiment_score) : Number(it.overall_sentiment_score)
    if (!Number.isFinite(score)) continue
    out.push({
      outlet: `av:${it.source.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      outletName: it.source,
      ours: !!mine && Number(mine.relevance_score) >= 0.3,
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

/**
 * Keep only Alpha Vantage articles that belong with Jarvis's own news: the same URL, the same
 * event (headline match), or about one of our tickers. A topic feed has up to 1,000 articles;
 * the rest would flood the finance column with single-source stories.
 */
export function matchAv(av: AvArticle[], ours: Pick<Article, 'url' | 'headline'>[]): AvArticle[] {
  const urls = new Set(ours.map((a) => a.url))
  const index = new Map<string, number[]>()
  ours.forEach((a, i) => {
    for (const t of tokens(a.headline)) index.set(t, [...(index.get(t) ?? []), i])
  })
  return av.filter((a) => {
    if (urls.has(a.url) || a.ours) return true
    const hits = new Map<number, number>()
    for (const t of tokens(a.headline)) for (const i of index.get(t) ?? []) hits.set(i, (hits.get(i) ?? 0) + 1)
    for (const [i, n] of hits) if (n >= 2 && sameStory(a.headline, ours[i].headline)) return true
    return false
  })
}

/** One topic per call: Alpha Vantage reads "a,b" as "articles about a AND b" (same for tickers). */
export const AV_TOPICS = ['financial_markets', 'economy_macro', 'earnings'] as const

export interface AvResult {
  articles: AvArticle[]
  calls: number
  /** what went wrong, in Alpha Vantage's words ("rate limit…", "earnings: 0 articles"); empty when fine */
  notes: string[]
}

export async function fetchSentiment(key: string, watch: WatchName[], f: typeof fetch = fetch, pauseMs = 1500): Promise<AvResult> {
  const out: AvResult = { articles: [], calls: 0, notes: [] }
  for (const topic of AV_TOPICS) {
    if (out.calls) await new Promise((r) => setTimeout(r, pauseMs)) // free tier also limits calls per second
    out.calls++
    try {
      const res = await f(`https://www.alphavantage.co/query?function=NEWS_SENTIMENT&topics=${topic}&sort=LATEST&limit=1000&apikey=${encodeURIComponent(key)}`, { signal: AbortSignal.timeout(30_000) })
      if (!res.ok) {
        out.notes.push(`${topic}: HTTP ${res.status}`)
        continue
      }
      const j = (await res.json()) as { feed?: AvItem[]; Information?: string; Note?: string; 'Error Message'?: string }
      const refused = j.Information ?? j.Note ?? j['Error Message']
      if (refused) {
        out.notes.push(`${topic}: ${String(refused).slice(0, 160)}`)
        break // a limit message means the next call would be refused too
      }
      const got = avArticles(j, watch)
      if (!got.length) out.notes.push(`${topic}: 0 articles`)
      out.articles.push(...got)
    } catch (e) {
      out.notes.push(`${topic}: ${(e as Error).message}`)
    }
  }
  // never let the key reach a note (notes are saved to jarvis-data and shown in the app)
  out.notes = out.notes.map((n) => n.split(key).join('[key]').split(encodeURIComponent(key)).join('[key]'))
  return out
}

export interface Collected {
  stories: Story[]
  feeds: FeedResult[]
  built: string
  /** outlets only known through Alpha Vantage (not rated): id → name */
  extraOutlets: Record<string, string>
}

export async function collect(o: { outlets: Outlet[]; watch: WatchName[]; held: string[]; previous?: Story[]; avKey?: string | null; now?: Date; fetch?: typeof fetch; extraOutlets?: Record<string, string>; avPauseMs?: number; places?: WherePlace[]; reads?: ReadonlyMap<string, Pick<Read, 'where'>> }): Promise<Collected & { av: (Omit<AvResult, 'articles'> & { kept: number }) | null; avScored: number }> {
  const now = o.now ?? new Date()
  // free news only: paywalled outlets are not fetched, and paid-only pages are dropped (paywall.ts)
  const fetched = await fetchAll(o.outlets.filter((x) => !isPaywalled(x.url)), o.fetch)
  const feeds = fetched.feeds
  const articles = fetched.articles.filter((a) => !isPaywalled(a.url) && !isHubPage(a.headline))
  const extraOutlets: Record<string, string> = {}
  // Alpha Vantage allows ~25 calls a day: it is called only when the job passes a key (once a day),
  // and earlier scores are carried forward from the previous stories by URL.
  const carried = (o.previous ?? []).flatMap((s) => s.articles).filter((a) => a.sentimentBy === 'alphavantage')
  const scored: (Article & { outletName?: string })[] = carried.map((a) => ({ ...a, outletName: o.extraOutlets?.[a.outlet] }))
  const avr = o.avKey ? await fetchSentiment(o.avKey, o.watch, o.fetch, o.avPauseMs) : null
  const kept = avr ? matchAv(avr.articles, articles) : []
  scored.push(...kept)
  {
    const byUrl = new Map(articles.map((a) => [a.url, a]))
    for (const s of scored) {
      if (isPaywalled(s.url)) continue
      const same = byUrl.get(s.url)
      if (same) Object.assign(same, { sentiment: s.sentiment, sentimentLabel: s.sentimentLabel, sentimentBy: s.sentimentBy })
      else {
        if (s.outlet.startsWith('av:')) extraOutlets[s.outlet] = s.outletName ?? s.outlet.slice(3)
        const { outletName: _n, ours: _o, ...a } = s as AvArticle
        articles.push(a)
        byUrl.set(a.url, a)
      }
    }
  }
  const outlets = [...o.outlets, ...Object.entries(extraOutlets).map(([id, name]) => unratedOutlet(id, name))]
  const built = buildStories({ articles, outlets, watch: o.watch, held: o.held, previous: o.previous, now })
  // the best 220, plus up to 40 more China stories so the China tab is not just what made the overall cut
  const stories = [...built.slice(0, 220), ...built.slice(220).filter((s) => s.section === 'world' && s.regions.includes('CN')).slice(0, 40)]
  // where each story happened: before the descriptions and feed clues are dropped below
  if (o.places) for (const s of stories) s.geo = placeStory(s.articles, o.places, o.reads)
  // keep the file small: one description per story, from the most central non-opinion outlet
  const omap = new Map(outlets.map((x) => [x.id, x]))
  for (const s of stories) {
    const keep = neutralPick(s.articles, omap, (a) => !!a.description)
    s.articles = s.articles.map(({ tags: _t, ...a }, i) => (s.articles[i] === keep ? a : { ...a, description: undefined }))
  }
  const scoredNow = stories.filter((x) => x.section === 'finance').reduce((n, x) => n + x.articles.filter((a) => a.sentimentBy === 'alphavantage').length, 0)
  return { stories, feeds, built: now.toISOString(), extraOutlets, av: avr ? { calls: avr.calls, notes: avr.notes, kept: kept.length } : null, avScored: scoredNow }
}

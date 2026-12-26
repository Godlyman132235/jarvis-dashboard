// "What big investors think" (J10) → research/investors.json in jarvis-data. Plain code, no model, free sources:
//   holdings  the SEC's quarterly 13F file, read once a quarter (or when a share is added): jobs/holdings13f.ts
//   quotes    word for word, out of free news articles about his shares (each opened once), plus investors' own letters
//             in jobs/investor-letters.json, each checked against the original by jobs/check-letters.mjs
// SEC rules: say who you are (SEC_CONTACT); without it holdings are not read.
// NOT ON A TIMER YET: until Sahaj approves it, it only runs by hand (npm run investors). Made to run once a day, as the
// last step of .github/workflows/research.yml (and timeout-minutes there from 10 to 20: a new quarter is about 200 MB):
//       - run: npm run investors
//         if: ${{ !cancelled() }}
//         env:
//           JARVIS_GITHUB_TOKEN: ${{ secrets.JARVIS_GITHUB_TOKEN }}
//           SEC_CONTACT: ${{ secrets.SEC_CONTACT }}
// Holds his tickers, so it is never one of the friend's shared feeds (api/_lib/feeds.js).
import { secUserAgent } from '../api/_lib/form4.js'
import type { Lot } from '../app/src/lib/market'
import type { WatchItem } from '../app/src/lib/watchlist'
import { todayPerth } from '../app/src/lib/dates'
import { shortName, storiesFor } from '../app/src/finance/headlines'
import { changeOf, mergeQuotes, pickHolders, quotesIn, type InvestorFile, type InvestorName, type InvestorQuote } from '../app/src/finance/investors'
import { isUSListing } from '../app/src/finance/stockResearch'
import type { Outlet, Story } from '../app/src/news/core'
import { isPaywalled } from '../app/src/news/paywall'
import { DataClient, noTokenHelp, readToken } from '../mcp/src/github'
import { validate } from '../mcp/src/validate'
import { readArticle } from './article-text'
import { cusips, FAILS_PAGE, middle, readQuarter, SETS_PAGE, zipLinks } from './holdings13f'
import LETTERS from './investor-letters.json'

const PATH = 'research/investors.json'
/** Articles opened in one run, and days an opened one is remembered (stories don't stay that long). */
const MAX_ARTICLES = 60
const REMEMBER_DAYS = 30
const FAILS_FILES = 4

interface Options { now?: Date; fetch?: typeof fetch; env?: Record<string, string | undefined>; log?: (s: string) => void; pauseMs?: number }
type Names = Record<string, InvestorName>

export async function runInvestors(data: DataClient, o: Options = {}): Promise<InvestorFile> {
  const log = o.log ?? ((s: string) => console.error(s))
  const f = o.fetch ?? fetch
  const now = o.now ?? new Date()
  const today = todayPerth(now)
  const prev = (await data.readJson<InvestorFile>(PATH)).data
  const lots = (await data.readJson<Lot[]>('holdings/lots.json')).data ?? []
  const watch = (await data.readJson<WatchItem[]>('watchlist.json')).data ?? []
  const tickers = [...new Set([...lots.map((l) => l.ticker), ...watch.filter((w) => w.listed && w.ticker).map((w) => w.ticker!)].map((t) => t.toUpperCase()))].sort()
  const names: Names = Object.fromEntries(tickers.map((t) => [t, prev?.names[t] ?? { holders: [], why: null, quotes: [] }]))

  // ---------- quotes ----------
  const stories = (await data.readJson<Story[]>('news/stories.json')).data ?? []
  const outlets = new Map(((await data.readJson<Outlet[]>('news/outlets.json')).data ?? []).map((x) => [x.id, x.name]))
  const research = (await data.readJson<{ names: Record<string, { overview?: { name: string | null } }> }>('research/stocks.json')).data
  const forget = new Date(Date.parse(today) - REMEMBER_DAYS * 86400_000).toISOString().slice(0, 10)
  const read: Record<string, string> = Object.fromEntries(Object.entries(prev?.read ?? {}).filter(([, d]) => d >= forget))
  const jobs = new Map<string, { source: string; published: string; tickers: string[] }>()
  for (const t of tickers) {
    for (const a of storiesFor(stories, { ticker: t }, 20).flatMap((s) => s.articles)) {
      if (read[a.url] || !/^https:\/\//.test(a.url) || /^https:\/\/news\.google\.com\//.test(a.url) || isPaywalled(a.url) || !Number.isFinite(Date.parse(a.time))) continue
      const j = jobs.get(a.url)
      if (j) j.tickers.push(t)
      else if (jobs.size < MAX_ARTICLES) jobs.set(a.url, { source: outlets.get(a.outlet) ?? a.outlet, published: todayPerth(new Date(a.time)), tickers: [t] })
    }
  }
  const company = (t: string) => shortName(watch.find((w) => w.ticker?.toUpperCase() === t)?.name ?? research?.names[t]?.overview?.name ?? '')
  const fresh: Record<string, InvestorQuote[]> = {}
  const queue = [...jobs]
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let j = queue.shift(); j; j = queue.shift()) {
      const [url, x] = j
      const { text } = await readArticle(url, f)
      read[url] = today
      if (text) for (const t of x.tickers) (fresh[t] ??= []).push(...quotesIn(text, company(t), { url, source: x.source, published: x.published }))
    }
  }))
  const letters = LETTERS as Record<string, InvestorQuote[]>
  for (const t of tickers) {
    const own = letters[t] ?? []
    names[t].quotes = mergeQuotes(own, [...(fresh[t] ?? []), ...names[t].quotes.filter((q) => !Object.values(letters).flat().some((l) => l.text === q.text))], today)
  }
  log(`quotes: ${jobs.size} articles opened, ${Object.values(fresh).flat().length} new; ${Object.values(names).reduce((s, n) => s + n.quotes.length, 0)} kept`)

  // ---------- holdings ----------
  const us = tickers.filter(isUSListing)
  let { set, period } = prev ?? { set: null, period: null }
  let note: string | null = null
  for (const t of tickers) if (!isUSListing(t)) names[t] = { ...names[t], holders: [], why: 'only US-listed shares are in these reports; Australian fund managers don’t have to publish what they hold on the ASX anywhere free' }
  try {
    const ua = secUserAgent(o.env)
    if (us.length && !ua.includes('@')) throw new Error('the SEC contact setting (SEC_CONTACT) is missing')
    if (us.length) {
      const get = async (url: string) => {
        await new Promise((r) => setTimeout(r, o.pauseMs ?? 250))
        const res = await f(url, { headers: { 'User-Agent': ua }, signal: AbortSignal.timeout(180_000) })
        if (!res.ok) throw new Error(`the SEC answered ${res.status}`)
        return res
      }
      const sets = zipLinks(await (await get(SETS_PAGE)).text(), /form13f\.zip$/i)
      if (!sets.length) throw new Error('the SEC page lists no 13F files')
      const missing = us.filter((t) => !prev?.names[t] || (!names[t].holders.length && !names[t].why))
      if (sets[0] !== set || missing.length) {
        const buffer = async (url: string) => Buffer.from(await (await get(url)).arrayBuffer())
        const fails: Buffer[] = []
        for (const url of zipLinks(await (await get(FAILS_PAGE)).text(), /cnsfails\w+\.zip$/i).slice(0, FAILS_FILES)) fails.push(await buffer(url))
        const byCusip = cusips(fails, us)
        const known = new Set(byCusip.values())
        const q = await readQuarter(await buffer(sets[0]), byCusip)
        const before = sets[1] ? await readQuarter(await buffer(sets[1]), byCusip) : null
        for (const t of us) {
          const all = q.holders.get(t) ?? []
          const old = new Map((before?.holders.get(t) ?? []).map((h) => [h.cik, h.shares]))
          const both = all.filter((h) => old.has(h.cik)).map((h) => h.shares / old.get(h.cik)!)
          const ratio = both.length >= 5 ? middle(both) : null
          const holders = pickHolders(all.map((h) => ({ ...h, change: changeOf(h.shares, old.get(h.cik) ?? null, !!before?.filers.has(h.cik), ratio) })))
          const why = holders.length ? null : !known.has(t) ? 'the SEC’s lists don’t link this ticker to its 13F entries' : all.length ? 'nobody who picks their shares reported a real position in it' : 'no manager reported holding it'
          names[t] = { ...names[t], holders, why }
        }
        set = sets[0]
        period = q.period
        log(`holdings: ${us.filter((t) => names[t].holders.length).length} of ${us.length} US shares, as of ${period}`)
      } else log('holdings: nothing newer at the SEC')
    }
  } catch (e) {
    note = `holdings not refreshed: ${(e as Error).message}`
    log(note)
  }

  const file: InvestorFile = { built: now.toISOString(), set, period, note, read, names }
  const problem = validate(PATH, file)
  if (problem) throw new Error(`Not saved: ${problem}`)
  await data.writeText(PATH, JSON.stringify(file, null, 1) + '\n', 'research: big investors')
  return file
}

// CLI
if (process.argv[1] && /investors\.(m?js|ts)$/.test(process.argv[1])) {
  const token = readToken()
  if (!token) {
    console.error(noTokenHelp())
    process.exit(1)
  }
  runInvestors(new DataClient({ token, repo: process.env.JARVIS_DATA_REPO }), { env: process.env })
    .then(() => console.error(`saved ${PATH}`))
    .catch((e) => {
      console.error(e.message)
      process.exit(1)
    })
}

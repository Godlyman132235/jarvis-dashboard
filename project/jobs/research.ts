// Daily research job (Step 6, stock pages): Alpha Vantage free tier → research/stocks.json.
// Budget: the free key allows about 25 calls a day; the news job uses up to 6 (3 topics, twice a day). This job uses at most
// 1 earnings-calendar call + MAX_OVERVIEWS others, once a Perth day, and stops at the first "limit reached" answer.
// The others are company overviews, less up to 3 earnings histories for names about to report (J19 preview page). Plain code, no model.
// Run in GitHub Actions (JARVIS_GITHUB_TOKEN + ALPHAVANTAGE_API_KEY) or on the Mac: `npm run research`.
import type { Lot } from '../app/src/lib/market'
import type { WatchItem } from '../app/src/lib/watchlist'
import { todayPerth } from '../app/src/lib/dates'
import { avRefusal, isUSListing, MAX_HISTORIES, parseEarningsCsv, parseEarningsHistory, parseOverview, pickHistoryTargets, pickOverviewTargets, prune, type ResearchFile } from '../app/src/finance/stockResearch'
import { DataClient, noTokenHelp, readToken } from '../mcp/src/github'
import { validate } from '../mcp/src/validate'

export const MAX_OVERVIEWS = 15
const AV = 'https://www.alphavantage.co/query?'
const PATH = 'research/stocks.json'

export async function runResearch(data: DataClient, o: { avKey: string | null; now?: Date; fetch?: typeof fetch; log?: (s: string) => void; pauseMs?: number }) {
  const log = o.log ?? ((s: string) => console.error(s))
  const f = o.fetch ?? fetch
  const now = o.now ?? new Date()
  const today = todayPerth(now)
  const stamp = now.toISOString()
  const prev = (await data.readJson<ResearchFile>(PATH)).data
  if (!o.avKey) return log('no ALPHAVANTAGE_API_KEY: nothing fetched'), 'no key'
  if (prev?.avDate === today) return log(`already ran today (${prev.avCalls} calls): nothing fetched`), 'already ran'

  const lots = (await data.readJson<Lot[]>('holdings/lots.json')).data ?? []
  const watch = (await data.readJson<WatchItem[]>('watchlist.json')).data ?? []
  const held = new Set(lots.map((l) => l.ticker.toUpperCase()))
  const all = [...new Set([...held, ...watch.filter((w) => w.listed && w.ticker).map((w) => w.ticker!.toUpperCase())])]
  const us = all.filter(isUSListing)
  const names = prune(prev?.names ?? {}, new Set(all), today)
  let calls = 0
  let note: string | null = null
  const call = async (q: string) => {
    calls++
    const res = await f(`${AV}${q}&apikey=${encodeURIComponent(o.avKey!)}`, { signal: AbortSignal.timeout(30_000) })
    if (!res.ok) throw new Error(`Alpha Vantage answered ${res.status}`)
    return res.text()
  }
  const pause = () => new Promise((r) => setTimeout(r, o.pauseMs ?? 1500)) // free tier: also a per-second limit

  // 1. next earnings dates: one call covers every US company for 3 months
  if (!us.length) log('no US names: Alpha Vantage not called')
  else try {
    const text = await call('function=EARNINGS_CALENDAR&horizon=3month')
    if (text.trim().startsWith('{')) note = avRefusal(JSON.parse(text)) ?? 'earnings calendar: unexpected answer'
    else {
      const got = parseEarningsCsv(text, us, today, stamp)
      if (!got) note = 'earnings calendar: answer was not the expected CSV (dates kept from before)'
      else {
        for (const t of us) names[t] = { ...names[t], earnings: got[t] ?? null }
        log(`earnings calendar: ${Object.keys(got).length}/${us.length} names have a date in the next 3 months`)
      }
    }
  } catch (e) {
    note = `earnings calendar: ${(e as Error).message}`
  }

  // 2. for names about to report: how past quarters went against expectations, once per report
  const histories = note ? [] : pickHistoryTargets(us, held, names, today, MAX_HISTORIES)
  let asked = 0
  for (const t of histories) {
    await pause()
    asked++
    try {
      const j = JSON.parse(await call(`function=EARNINGS&symbol=${encodeURIComponent(t)}`)) as Record<string, unknown>
      const refused = avRefusal(j)
      if (refused) { note = `earnings history ${t}: ${refused}`; break }
      const past = parseEarningsHistory(j, stamp, names[t].earnings!.reportDate)
      if (past) names[t] = { ...names[t], past }
      else log(`earnings history ${t}: no data from Alpha Vantage`)
    } catch (e) {
      log(`earnings history ${t}: ${(e as Error).message}`)
    }
  }

  // 3. company overviews, oldest first, holdings first
  const targets = note ? [] : pickOverviewTargets(us, held, names, now, MAX_OVERVIEWS - asked)
  let fresh = 0
  for (const t of targets) {
    await pause()
    try {
      const j = JSON.parse(await call(`function=OVERVIEW&symbol=${encodeURIComponent(t)}`)) as Record<string, unknown>
      const refused = avRefusal(j)
      if (refused) { note = `overview ${t}: ${refused}`; break }
      const ov = parseOverview(j, stamp)
      if (ov) { names[t] = { ...names[t], overview: ov }; fresh++ } else log(`overview ${t}: no data from Alpha Vantage`)
    } catch (e) {
      log(`overview ${t}: ${(e as Error).message}`)
    }
  }
  log(`overviews: ${fresh}/${targets.length} refreshed; ${calls} Alpha Vantage calls${note ? `; stopped: ${note}` : ''}`)

  const file: ResearchFile = { built: stamp, avDate: today, avCalls: calls, note, names }
  const problem = validate(PATH, file)
  if (problem) throw new Error(`Not saved: ${problem}`)
  await data.writeText(PATH, JSON.stringify(file, null, 1) + '\n', `research: ${fresh} overviews, earnings dates`)
  return file
}

// CLI
if (process.argv[1] && /research\.(m?js|ts)$/.test(process.argv[1])) {
  const token = readToken()
  if (!token) {
    console.error(noTokenHelp())
    process.exit(1)
  }
  runResearch(new DataClient({ token, repo: process.env.JARVIS_DATA_REPO }), { avKey: process.env.ALPHAVANTAGE_API_KEY || null })
    .then((r) => console.error(typeof r === 'string' ? r : `saved ${PATH}`))
    .catch((e) => {
      console.error(e.message)
      process.exit(1)
    })
}

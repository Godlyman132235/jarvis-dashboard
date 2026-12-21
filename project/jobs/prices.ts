// Prices job (Phase 7b, fills the missing 4e): every 30 min while the ASX or the US market is open.
// Plain code, no model. Fetches quotes for holdings + watchlist + top-20 (Yahoo Finance through the
// same proxy code as the app, api/_lib/proxy.js), the AUD/USD rate (Frankfurter / ECB) and daily
// history, and writes market/quotes.json, market/fx.json, market/history/{ticker}.json to jarvis-data.
// Run in GitHub Actions (token in JARVIS_GITHUB_TOKEN) or on the Mac: `npm run prices`.
//
// Rules (skill market-data-integrity): every figure carries source + time; a failed fetch keeps the
// last good value and marks it stale; a quote that moved over 60% is rejected, never patched; nothing
// is interpolated. Both markets closed: stop quickly (set PRICES_FORCE=1 to run anyway).
import { handle } from '../api/_lib/proxy.js'
import { anyMarketOpen, localParts, marketOf, marketState, type Holidays } from '../app/src/lib/alerts'
import { hmToMin } from '../app/src/lib/schedule'
import { DataClient, noTokenHelp, readToken } from '../mcp/src/github'
import { validate } from '../mcp/src/validate'
import holidayFile from './market-holidays.json'
import top20Seed from './top20-seed.json'
import { allSymbols, loadUniverse, type Top20Row } from './universe'

export type Api = <T>(path: string) => Promise<T>

/** Default: run the proxy code in-process (same as jarvis-mcp). */
export const localApi: Api = async <T>(path: string) => {
  const res = await handle(new Request(`http://local${path}`))
  const body = (await res.json()) as T & { error?: string }
  if (!res.ok || body?.error) throw new Error(body?.error ?? `price service ${res.status}`)
  return body
}

interface YQuote {
  symbol: string
  name: string | null
  exchange: string | null
  currency: string | null
  price: number
  prevClose: number | null
  change: number | null
  changePct: number | null
  asOf: string
  fetched: string
  source: string
  delayed: boolean
  suspect: boolean
  error?: string
}
interface StoredQuote {
  price: number | null
  currency: string
  change?: number | null
  changePct?: number | null
  prevClose?: number | null
  name?: string | null
  exchange?: string | null
  asOf: string
  fetched?: string
  source: string
  delayed?: boolean
  suspect?: boolean
  stale?: boolean
}
interface Candle {
  time: string
  open: number
  high: number
  low: number
  close: number
  volume: number | null
}

export interface PricesResult {
  skipped: boolean
  fetched: number
  failed: string[]
  rejected: string[]
  history: number
  fx: 'ok' | 'stale' | 'none'
}

const HOLIDAYS = holidayFile as unknown as Holidays
const CHUNK = 10
const HISTORY_PER_RUN = 45

async function save(data: DataClient, path: string, value: unknown, message: string, compact = false) {
  const problem = validate(path, value)
  if (problem) throw new Error(`Not saved: ${problem}`)
  await data.writeText(path, (compact ? JSON.stringify(value) : JSON.stringify(value, null, 2)) + '\n', message)
}

/** First run of a market's day (the 30 minutes after the open): history is refreshed then. */
function justOpened(sym: string, now: number, holidays: Holidays): boolean {
  const m = marketOf(sym)
  const s = marketState(m, now, holidays)
  if (!s.open) return false
  const tz = m === 'ASX' ? 'Australia/Sydney' : 'America/New_York'
  const open = hmToMin(m === 'ASX' ? '10:00' : '09:30')
  const lp = localParts(tz, now)
  return lp.min >= open && lp.min < open + 30
}

/** Daily candles from a 1y chart, oldest first, today's unfinished candle left out. */
export function candlesFrom(points: { t: number; o: number; h: number; l: number; c: number; v: number | null }[], sym: string, now: number, holidays: Holidays): Candle[] {
  const m = marketOf(sym)
  const tz = m === 'ASX' ? 'Australia/Sydney' : 'America/New_York'
  const today = marketState(m, now, holidays)
  const byDate = new Map<string, Candle>()
  for (const p of points) {
    if (!(p.c > 0) || !(p.h > 0) || !(p.l > 0) || !(p.o > 0)) continue // a gap stays a gap
    const time = localParts(tz, p.t * 1000).date
    if (today.open && time === today.date) continue
    byDate.set(time, { time, open: p.o, high: p.h, low: p.l, close: p.c, volume: p.v ?? null })
  }
  return [...byDate.values()].sort((a, b) => (a.time < b.time ? -1 : 1))
}

export async function runPrices(
  data: DataClient,
  o: { now?: Date; force?: boolean; api?: Api; log?: (s: string) => void; holidays?: Holidays } = {},
): Promise<PricesResult> {
  const log = o.log ?? ((s: string) => console.error(s))
  const api = o.api ?? localApi
  const holidays = o.holidays ?? HOLIDAYS
  const now = (o.now ?? new Date()).getTime()
  const open = anyMarketOpen(now, holidays)
  const result: PricesResult = { skipped: false, fetched: 0, failed: [], rejected: [], history: 0, fx: 'none' }
  if (!o.force && !open.ASX && !open.US) {
    const a = marketState('ASX', now, holidays)
    const u = marketState('US', now, holidays)
    log(`Both markets are closed (ASX: ${a.reason}; US: ${u.reason}). Nothing to do.`)
    return { ...result, skipped: true }
  }
  // 1. top-20: seed once from the repo (researched list with source + date), then it is edited in jarvis-data
  const have = await data.readJson<Top20Row[]>('market/top20.json')
  if (!have.data) {
    await save(data, 'market/top20.json', top20Seed, 'prices: seed top-20 list (S&P 500 + ASX 200)')
    log(`top-20: seeded ${top20Seed.length} tickers`)
  }
  const { universe } = await loadUniverse(data)
  const symbols = allSymbols(universe)
  const wanted = symbols.filter((s) => o.force || open[marketOf(s)])
  log(`markets open: ASX ${open.ASX ? 'yes' : 'no'}, US ${open.US ? 'yes' : 'no'}; ${symbols.length} tickers, fetching ${wanted.length}`)

  // 2. quotes
  const prev = (await data.readJson<Record<string, StoredQuote>>('market/quotes.json')).data ?? {}
  const next: Record<string, StoredQuote> = {}
  for (const s of symbols) if (prev[s]) next[s] = prev[s] // closed-market tickers keep their last close; others dropped from the file
  const nowIso = new Date(now).toISOString()
  for (let i = 0; i < wanted.length; i += CHUNK) {
    const part = wanted.slice(i, i + CHUNK)
    let body: Record<string, YQuote> = {}
    try {
      body = await api<Record<string, YQuote>>(`/api/quotes?s=${part.map(encodeURIComponent).join(',')}`)
    } catch (e) {
      log(`price service failed for ${part.join(', ')}: ${(e as Error).message}`)
    }
    for (const s of part) {
      const r = body[s]
      if (r && !r.error && !r.suspect && r.price > 0 && r.currency) {
        next[s] = {
          price: r.price,
          currency: r.currency,
          change: r.change,
          changePct: r.changePct,
          prevClose: r.prevClose,
          name: r.name,
          exchange: r.exchange,
          asOf: r.asOf,
          fetched: r.fetched ?? nowIso,
          source: r.source,
          delayed: r.delayed,
          suspect: false,
          stale: false,
        }
        result.fetched++
      } else {
        // keep the last good value, marked stale (never a gap filled by guessing)
        if (r?.suspect) result.rejected.push(s)
        else result.failed.push(s)
        if (prev[s]) next[s] = { ...prev[s], stale: true }
        log(`${s}: ${r?.suspect ? 'moved over 60%, rejected (kept last good value)' : `no quote (${r?.error ?? 'no answer'})`}`)
      }
    }
  }
  await save(data, 'market/quotes.json', next, 'prices: quotes')

  // 3. FX (AUD in USD), Frankfurter / ECB reference rate
  const prevFx = (await data.readJson<Record<string, { rate: number | null; asOf: string; source: string; stale?: boolean }>>('market/fx.json')).data ?? {}
  try {
    const r = await api<{ rate: number; date: string; source: string }>('/api/fx?base=AUD&to=USD')
    prevFx.AUDUSD = { rate: r.rate, asOf: `${r.date}T00:00:00Z`, source: `${r.source}, rate date ${r.date}`, stale: false }
    result.fx = 'ok'
  } catch (e) {
    log(`fx: ${(e as Error).message}`)
    if (prevFx.AUDUSD) {
      prevFx.AUDUSD = { ...prevFx.AUDUSD, stale: true }
      result.fx = 'stale'
    }
  }
  await save(data, 'market/fx.json', prevFx, 'prices: fx')

  // 4. history: when a market has just opened, or a ticker has no file yet (never more than 45 a run)
  let haveFiles: string[] = []
  try {
    haveFiles = await data.list('market/history')
  } catch (e) {
    log(`history folder not read: ${(e as Error).message}`)
  }
  const need = wanted.filter((s) => o.force || justOpened(s, now, holidays) || !haveFiles.includes(`${s}.json`)).slice(0, HISTORY_PER_RUN)
  for (const s of need) {
    try {
      const c = await api<{ points: { t: number; o: number; h: number; l: number; c: number; v: number | null }[] }>(`/api/chart?s=${encodeURIComponent(s)}&range=1y`)
      const rows = candlesFrom(c.points, s, now, holidays)
      if (!rows.length) throw new Error('no candles')
      await save(data, `market/history/${s}.json`, rows, `prices: history ${s}`, true)
      result.history++
    } catch (e) {
      log(`${s}: history not updated (${(e as Error).message})`)
    }
  }
  log(`quotes ${result.fetched} ok, ${result.failed.length} failed, ${result.rejected.length} rejected; fx ${result.fx}; history ${result.history} files`)
  if (wanted.length && result.fetched === 0) throw new Error('No price could be fetched this run (the last good values were kept and marked stale).')
  return result
}

// CLI
if (process.argv[1] && /prices\.(m?js|ts)$/.test(process.argv[1])) {
  const token = readToken()
  if (!token) {
    console.error(noTokenHelp())
    process.exit(1)
  }
  runPrices(new DataClient({ token, repo: process.env.JARVIS_DATA_REPO }), { force: process.env.PRICES_FORCE === '1' })
    .then(() => process.exit(0))
    .catch((e) => {
      console.error(`prices job failed: ${(e as Error).message}`)
      process.exit(1)
    })
}

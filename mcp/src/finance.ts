// Phase 4 Jarvis tools: get_quote, get_stats, watch_ticker, add_lot, and the portfolio lines in
// the snapshot. Prices and filings come through the same proxy code the app uses
// (api/_lib/proxy.js), so Jarvis and the app always agree. Research only, never advice.
import { handle } from '../../api/_lib/proxy.js'
import { todayPerth } from '../../app/src/lib/dates'
import { asOfLabel, compact, currencyOf, exchangeOf, lotResult, money, pct, price, totals, type FxDay, type Lot, type Quote } from '../../app/src/lib/market'
import { stats, type Company } from '../../app/src/finance/fundamentals'
import { mainCurrency, RUNS, SEED, whatIfs, type HistoryAnswer, type Way } from '../../app/src/finance/maths'
import { RESEARCH } from '../../app/src/finance/research'
import { INDUSTRIES, watchId, type WatchItem } from '../../app/src/lib/watchlist'
import { newId } from '../../app/src/lib/todo'
import { DataClient, DataError } from './github'
import { lotsKey, portfolioFrom, type PortfolioOffer } from '../../jobs/widget'
import { validate } from './validate'

const LOTS = 'holdings/lots.json'
const WATCH = 'watchlist.json'
const TICKER = /^[A-Z0-9.^=-]{1,12}$/
const FOOT = 'Research only. Not financial advice.'

export type Api = <T>(path: string) => Promise<T>

/** Default: run the proxy in-process (no server needed on the Mac). */
export const localApi: Api = async <T>(path: string) => {
  const res = await handle(new Request(`http://local${path}`))
  const body = (await res.json()) as T & { error?: string }
  if (!res.ok || body?.error) throw new DataError(`Price/filings service: ${body?.error ?? res.status}`)
  return body
}

const norm = (t: string) => t.trim().toUpperCase()

export class Finance {
  constructor(
    private data: DataClient,
    private api: Api = localApi,
    private now: () => Date = () => new Date(),
  ) {}

  private quoteLine(t: string, q: (Quote & { error?: string }) | undefined): string {
    if (!q || q.error) return `${t}: [NO DATA: ${q?.error ?? 'no answer'}]`
    if (q.suspect) return `${t}: [NO DATA: price held back: it moved over 60% in a day, which usually means a data error or an unflagged split] · ${q.source}`
    const move = q.changePct === null ? '' : ` ${pct(q.changePct)} today (previous close ${q.prevClose})`
    return `${t} ${q.price} ${q.currency}${move} · ${q.source}, last trade ${asOfLabel(q.asOf, this.now())}${q.delayed ? ' (ASX, ~20 min delayed)' : ''}${q.suspect ? ' [held back: moved over 60%]' : ''}`
  }

  async quotes(tickers: string[]): Promise<Record<string, Quote & { error?: string }>> {
    return this.api(`/api/quotes?s=${tickers.map(encodeURIComponent).join(',')}`)
  }

  async getQuote(i: { tickers: string[] }): Promise<string> {
    const list = [...new Set(i.tickers.map(norm))]
    const bad = list.filter((t) => !TICKER.test(t))
    if (bad.length) throw new DataError(`Not a ticker: ${bad.join(', ')}. ASX tickers end in .AX (e.g. BHP.AX); indexes start with ^ (e.g. ^AXJO).`)
    const q = await this.quotes(list)
    return [...list.map((t) => this.quoteLine(t, q[t])), FOOT].join('\n')
  }

  async getStats(i: { ticker: string }): Promise<string> {
    const t = norm(i.ticker)
    if (!TICKER.test(t)) throw new DataError(`Not a ticker: ${i.ticker}.`)
    const q = (await this.quotes([t]))[t]
    const out = [this.quoteLine(t, q)]
    if (q && !q.error && !q.suspect) out.push(`52-week range ${q.low52}–${q.high52} · volume today ${q.volume === null ? '—' : compact(q.volume)} (Yahoo Finance)`)
    const us = !/\.[A-Z]{1,3}$/.test(t) && !t.startsWith('^') && !t.includes('=')
    if (!us) {
      out.push(t.endsWith('.AX') ? '[NO DATA: P/E, statements and ratios are not available free for ASX]' : '[NO DATA: not an SEC filer]')
      return [...out, FOOT].join('\n')
    }
    let co: Company
    try {
      co = await this.api<Company>(`/api/sec/company?ticker=${encodeURIComponent(t)}`)
    } catch (e) {
      out.push(`[NO DATA: ${(e as Error).message}]`)
      return [...out, FOOT].join('\n')
    }
    const s = stats(co.facts, q && !q.error && !q.suspect && q.currency === 'USD' ? q.price : null, todayPerth(this.now()))
    const src = `SEC EDGAR, fetched ${asOfLabel(co.asOf, this.now())}`
    out.push(
      `Company: ${co.name} (SEC industry: ${co.sic ?? 'n/a'})`,
      `Market cap: ${s.marketCap ? `US$${compact(s.marketCap.val)} (price × ${compact(s.marketCap.shares)} shares on ${s.marketCap.sharesAsOf}; ${src})` : '[NO DATA: no recent share count]'}`,
      `P/E (trailing 12 months): ${s.pe !== null ? `${s.pe.toFixed(1)}× (price ÷ diluted EPS US$${s.ttmEps!.val.toFixed(2)} to ${s.ttmEps!.end}; ${src})` : `[NO DATA: ${s.peNote ?? 'no EPS in filings'}]`}`,
      `Price/sales: ${s.ps !== null ? `${s.ps.toFixed(1)}×` : '[NO DATA]'} · Net margin: ${s.netMargin ? `${s.netMargin.val.toFixed(1)}%` : '[NO DATA]'}`,
      `Liquidity: current ratio ${s.current ? `${s.current.val.toFixed(2)}×` : '[NO DATA]'}, quick ratio ${s.quick ? `${s.quick.val.toFixed(2)}×` : '[NO DATA]'}${s.current ? ` (balance sheet ${s.current.end})` : ''}`,
      `Debt/equity: ${s.debtToEquity ? `${s.debtToEquity.val.toFixed(2)}× (${s.debtToEquity.end})` : '[NO DATA]'}`,
      `Latest filings: ${co.filings.filter((f) => f.form !== '4').slice(0, 3).map((f) => `${f.form} ${f.date}`).join(', ') || 'none'}`,
    )
    return [...out, FOOT].join('\n')
  }

  /** The stock page's what-if fan in words: the same sums and settings (app/src/finance/maths.ts), so the figures match. */
  async getWhatIfs(i: { ticker: string; way?: Way; years?: number; aud?: boolean }): Promise<string> {
    const t = norm(i.ticker)
    if (!TICKER.test(t)) throw new DataError(`Not a ticker: ${i.ticker}.`)
    const { way = 'smooth', years = 1 } = i
    const h = await this.api<HistoryAnswer>(`/api/history?s=${encodeURIComponent(t)}`)
    const own = h.currency ? mainCurrency(h.currency).code : null
    let fx: { rates: FxDay[]; source: string } | null = null
    if (i.aud && own && own !== 'AUD' && h.days.length) {
      const from = new Date(Date.parse(h.days[0][0]) - 7 * 86_400_000).toISOString().slice(0, 10)
      fx = await this.api<{ rates: FxDay[]; source: string }>(`/api/fxseries?base=${own}&to=AUD&from=${from}`)
    }
    const r = whatIfs(h, { way, years, fx: fx?.rates })
    if ('why' in r) return [`${t}: [NO DATA: ${r.why}]`, FOOT].join('\n')
    const end = r.bands.map((b) => `${price(b.at(-1)!, r.currency)} (${pct((b.at(-1)! / r.start.price - 1) * 100, 0)})`)
    const past = way === 'smooth' ? 'random daily steps with the growth and swings of its real past' : 'random 21-day stretches of its real past, crashes included'
    const ccy = own === 'AUD' ? '' : fx ? ' In A$, past currency moves included.' : ` In ${r.currency}, moves against the A$ not included.`
    return [
      `${t}: ${RUNS.toLocaleString('en-AU')} what-ifs over ${years} year${years === 1 ? '' : 's'}, a range and NOT a forecast. Start ${price(r.start.price, r.currency)}, close of ${r.start.date}.`,
      `1 in 20 ended below ${end[0]}, 1 in 4 below ${end[1]}, the middle one ${end[2]}, 1 in 4 above ${end[3]}, 1 in 20 above ${end[4]}. ${Math.round(r.below * 100)} in 100 ended below the start.`,
      `Assumes ${past}: ${pct(r.growth * 100, 0)} a year, swings ±${Math.round(r.swings * 100)}% a year, ${r.from} to ${r.start.date} (${r.moves} daily moves, ${r.perYear} counted as a year). If that past was unusually good or bad, so is this. Dividends count as put back in; no fees or tax.${ccy}${r.pauses ? ` Trading stopped for over 10 days ${r.pauses} time(s).` : ''} Seed ${SEED}.`,
      `Source: ${h.source}${fx ? `; ${fx.source}` : ''}, fetched ${asOfLabel(h.asOf, this.now())}.`,
      FOOT,
    ].join('\n')
  }

  async watchTicker(i: { ticker?: string; name?: string; industry: string; tier: 'major' | 'emerging'; source: string; note?: string }): Promise<string> {
    const ind = INDUSTRIES.find((x) => x.id === i.industry || x.label.toLowerCase() === i.industry.toLowerCase())
    if (!ind) throw new DataError(`Industry must be one of: ${INDUSTRIES.map((x) => x.id).join(', ')}.`)
    if (!i.source.trim()) throw new DataError('Say who says it belongs there (source), e.g. "SEC industry code: Aircraft".')
    let ticker: string | null = null
    let name = i.name?.trim() ?? ''
    if (i.ticker) {
      ticker = norm(i.ticker)
      if (!TICKER.test(ticker)) throw new DataError(`Not a ticker: ${i.ticker}.`)
      const q = (await this.quotes([ticker]))[ticker]
      if (!q || q.error) throw new DataError(`Couldn't find ${ticker} on Yahoo Finance (${q?.error ?? 'no answer'}). ASX tickers end in .AX.`)
      name = name || q.name || ticker
    }
    if (!name) throw new DataError('Give a ticker, or a name for a private company.')
    const item: WatchItem = {
      id: watchId(ticker, name),
      ticker,
      name,
      industry: ind.id,
      listed: !!ticker,
      tier: i.tier,
      note: i.note?.trim() || null,
      source: i.source.trim(),
      sourceUrl: null,
      ipo: ticker ? null : 'no IPO filing checked yet',
      asOf: todayPerth(this.now()),
      researched: null,
      updated: this.now().toISOString(),
    }
    let existed = false
    await this.data.update<WatchItem[]>(WATCH, [], (cur) => {
      existed = cur.some((w) => w.id === item.id)
      return existed ? cur.map((w) => (w.id === item.id ? { ...w, ...item } : w)) : [...cur, item]
    }, validate, `jarvis: watch ${ticker ?? name}`)
    return `${existed ? 'Updated' : 'Added'} ${name}${ticker ? ` (${ticker})` : ' (private, news-only row)'} in ${ind.label}, ${i.tier}. Source: ${item.source}.`
  }

  async addLot(i: { ticker: string; date: string; units: number; price: number; fees?: number; currency?: string; note?: string }): Promise<string> {
    const ticker = norm(i.ticker)
    if (!TICKER.test(ticker)) throw new DataError(`Not a ticker: ${i.ticker}. ASX tickers end in .AX.`)
    const today = todayPerth(this.now())
    if (!/^\d{4}-\d{2}-\d{2}$/.test(i.date) || i.date > today) throw new DataError('date must be YYYY-MM-DD, today or earlier.')
    if (!(i.units > 0) || !(i.price > 0) || (i.fees ?? 0) < 0) throw new DataError('units and price must be more than 0; fees 0 or more.')
    const currency = (i.currency ?? currencyOf(ticker)).toUpperCase()
    const q = (await this.quotes([ticker]))[ticker]
    if (!q || q.error) throw new DataError(`Couldn't find ${ticker} on Yahoo Finance (${q?.error ?? 'no answer'}).`)
    if (q.currency && q.currency !== currency) throw new DataError(`${ticker} trades in ${q.currency}, not ${currency}. Give the price in ${q.currency}.`)
    const lot: Lot = { id: newId('l'), ticker, exchange: exchangeOf(ticker), date: i.date, units: i.units, price: i.price, fees: i.fees ?? 0, currency, source: 'manual', note: i.note?.trim() || null, updated: this.now().toISOString() }
    await this.data.update<Lot[]>(LOTS, [], (cur) => [...cur, lot], validate, `jarvis: add lot ${ticker}`)
    const cost = Math.round((lot.units * lot.price + lot.fees) * 100)
    return `Added lot: ${lot.units} × ${ticker} at ${money(Math.round(lot.price * 100), currency)} on ${lot.date}, fees ${money(Math.round(lot.fees * 100), currency)} → cost ${money(cost, currency)} [${lot.id}]. ${FOOT}`
  }

  /**
   * Portfolio for widget.json: AUD value and today's %, USD = AUD ÷ USD→AUD rate, asOf = oldest price
   * used. 'none' when there are no holdings. If any holding has no price or rate the total would be
   * incomplete, so undefined (keep what is stored; never a partial total shown as the whole).
   */
  async portfolioForWidget(): Promise<PortfolioOffer> {
    const lots = (await this.data.readJson<Lot[]>(LOTS)).data ?? []
    if (!lots.length) return 'none'
    const tickers = [...new Set(lots.map((l) => l.ticker.toUpperCase()))]
    const q = await this.quotes(tickers)
    if (tickers.some((t) => !q[t] || q[t].error || q[t].suspect)) return undefined
    const ccys = [...new Set(['USD', ...lots.map((l) => l.currency).filter((c) => c !== 'AUD')])]
    const fx: Record<string, number | null> = { AUD: 1 }
    for (const c of ccys) fx[c] = (await this.api<{ rate: number }>(`/api/fx?base=${c}&to=AUD&date=latest`).catch(() => null))?.rate ?? null
    const rows = lots.map((l) => lotResult(l, q[l.ticker.toUpperCase()], fx[l.currency] ?? null, fx[l.currency] ?? null)) // value and day only: cost isn't shown
    const t = totals(rows)
    if (t.excluded.length) return undefined
    const asOf = tickers.map((tk) => q[tk].asOf).sort()[0]
    return portfolioFrom(t, fx.USD, asOf, false, lotsKey(lots)) ?? undefined
  }

  /** Every company he holds or watches: the snapshot looks for them in his own words. A holding's name comes from its
   *  quote, else from the app's starter list; without either its ticker still counts. */
  async companies(): Promise<{ ticker: string | null; name: string | null }[]> {
    const [lots, watch] = await Promise.all([this.data.readJson<Lot[]>(LOTS), this.data.readJson<WatchItem[]>(WATCH)])
    const held = [...new Set((lots.data ?? []).map((l) => l.ticker.toUpperCase()))]
    const quotes = held.length ? await this.quotes(held).catch(() => null) : null
    return [
      ...held.map((ticker) => ({ ticker, name: quotes?.[ticker]?.name ?? RESEARCH.find((r) => r.ticker === ticker)?.name ?? null })),
      ...(watch.data ?? []).map((w) => ({ ticker: w.ticker, name: w.name })),
    ]
  }

  /** Snapshot lines: today's move and since-bought in percent, plus each holding's price and day move. No holding value,
   *  cost, dollar gain or share count: the snapshot may be read by an AI that is not his own Claude (his choice, 25 Dec 2026). */
  async portfolioLines(): Promise<string[]> {
    const lots = (await this.data.readJson<Lot[]>(LOTS)).data ?? []
    if (!lots.length) return []
    const tickers = [...new Set(lots.map((l) => l.ticker.toUpperCase()))]
    try {
      const q = await this.quotes(tickers)
      const ccys = [...new Set(lots.map((l) => l.currency).filter((c) => c !== 'AUD'))]
      const fxNow: Record<string, number | null> = { AUD: 1 }
      for (const c of ccys) fxNow[c] = (await this.api<{ rate: number }>(`/api/fx?base=${c}&to=AUD&date=latest`).catch(() => null))?.rate ?? null
      const fxBuy = async (l: Lot) => (l.currency === 'AUD' ? 1 : (await this.api<{ rate: number }>(`/api/fx?base=${l.currency}&to=AUD&date=${l.date}`).catch(() => null))?.rate ?? null)
      const rows = []
      for (const l of lots) rows.push(lotResult(l, q[l.ticker.toUpperCase()]?.error ? undefined : q[l.ticker.toUpperCase()], await fxBuy(l), fxNow[l.currency] ?? null))
      const t = totals(rows)
      const out = [
        `Today ${t.dayPct === null ? '[NO DATA: no previous close]' : pct(t.dayPct)} · since bought ${t.pctAud === null ? '[NO DATA: no price or exchange rate]' : pct(t.pctAud)}, in AUD incl. currency moves (dollar amounts are only in the app)`,
        ...tickers.map((tk) => `- ${tk}: ${q[tk]?.error ? `[NO DATA: ${q[tk].error}]` : `${q[tk].price} ${q[tk].currency}, ${pct(q[tk].changePct)} today`}`),
      ]
      if (t.dayMissing.length) out.push(`[NO DATA: day change for ${t.dayMissing.join(', ')} (no previous close); today's figure leaves them out]`)
      if (t.excluded.length) out.push(`Not in totals: ${t.excluded.map((e) => `${e.ticker} (${e.reason})`).join(', ')}`)
      return out
    } catch (e) {
      return [`[NO DATA: prices unreachable (${(e as Error).message})]`, ...tickers.map((tk) => `- ${tk}`)]
    }
  }
}

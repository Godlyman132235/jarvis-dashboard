// Which tickers the prices and alerts jobs care about: holdings, watchlist, top-20 (Phase 7).
// Shared by jobs/prices.ts and jobs/alerts.ts so both always agree.
import type { Universe } from '../app/src/lib/alerts'
import type { Lot } from '../app/src/lib/market'
import type { WatchItem } from '../app/src/lib/watchlist'
import type { DataClient } from '../mcp/src/github'

export interface Top20Row {
  ticker: string
  name: string
  index: 'S&P 500' | 'ASX 200'
  rank: number
  marketCap?: number | null
  source: string
  asOf: string
}

/** A lot's Yahoo symbol: ASX tickers end in .AX (a lot may store "VAS" with exchange "ASX"). */
export function symbolOfLot(l: Pick<Lot, 'ticker' | 'exchange'>): string {
  const t = l.ticker.trim().toUpperCase()
  return l.exchange?.toUpperCase() === 'ASX' && !t.endsWith('.AX') ? `${t}.AX` : t
}

export function universeOf(lots: Lot[] | null, watchlist: WatchItem[] | null, top20: Top20Row[] | null): Universe {
  return {
    holdings: [...new Set((lots ?? []).map(symbolOfLot))],
    watchlist: [...new Set((watchlist ?? []).filter((w) => w.listed !== false && w.ticker).map((w) => w.ticker!.trim().toUpperCase()))],
    top20: (top20 ?? []).map((t) => ({ ticker: t.ticker.toUpperCase(), index: t.index })),
  }
}

export const allSymbols = (u: Universe): string[] => [...new Set([...u.holdings, ...u.watchlist, ...u.top20.map((t) => t.ticker)])]

export async function loadUniverse(data: DataClient): Promise<{ universe: Universe; top20: Top20Row[] | null }> {
  const [lots, watch, top20] = await Promise.all([
    data.readJson<Lot[]>('holdings/lots.json'),
    data.readJson<WatchItem[]>('watchlist.json'),
    data.readJson<Top20Row[]>('market/top20.json'),
  ])
  return { universe: universeOf(lots.data, watch.data, top20.data), top20: top20.data }
}

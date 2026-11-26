// Watchlist (watchlist.json): listed companies by industry, plus private companies as
// news-only rows with an IPO flag. Every row names who says it belongs there (B1.2).

export const INDUSTRIES = [
  { id: 'defence', label: 'Defence' },
  { id: 'energy', label: 'Energy' },
  { id: 'banking-fintech', label: 'Banking & fintech' },
  { id: 'ai-tech', label: 'AI & tech' },
  { id: 'healthcare', label: 'Healthcare' },
  { id: 'entertainment', label: 'Entertainment' },
  { id: 'other', label: 'Other' },
] as const
export type Industry = (typeof INDUSTRIES)[number]['id']

export interface WatchItem {
  id: string
  ticker: string | null
  name: string
  industry: Industry
  listed: boolean
  tier: 'major' | 'emerging'
  note: string | null
  source: string
  sourceUrl?: string | null
  /** private companies: IPO status in words, with who reported it */
  ipo?: string | null
  asOf?: string
  researched?: string | null
  updated?: string
}

export const watchId = (ticker: string | null, name: string) =>
  `w-${(ticker ?? name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`

const EPOCH = new Date(0).toISOString()
/** Old or hand-written rows without id/source get stable ones so they merge item by item. */
export function normWatch(list: Partial<WatchItem>[] | null): WatchItem[] {
  return (list ?? [])
    .filter((w) => w.name)
    .map((w) => ({
      ...(w as WatchItem),
      id: w.id ?? watchId(w.ticker ?? null, w.name!),
      source: w.source ?? 'added by hand',
      updated: w.updated ?? EPOCH,
    }))
}

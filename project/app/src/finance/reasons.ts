// "Possible reasons, not known" under a trade: the shape of market/insiders/reasons.json, written by
// jobs/reasons.ts and read by the trade tables. Each reason is a public fact with its link and date, never
// a claim about why someone traded. The file is Sahaj's own: which trades were looked up follows what he
// holds and watches, so it is not one of the friend's shared feeds (api/_lib/feeds.js).
import { accOf, type Row } from './insiders'

export const REASONS = 'market/insiders/reasons.json'
export const LABEL = 'Possible reasons, not known'
export const NONE_FOUND = 'no public reason found'
export const MAX_REASONS = 3

/** Says what was looked in. News is left out on purpose: the feed only holds about two days, so it mostly was not checked. */
export const noneFound = (group: Row['group']) =>
  `${NONE_FOUND} in the report’s notes${group === 'politician' ? ', company filings or committee seats' : ' or company filings'}`

export interface Reason {
  text: string
  url: string
  /** day the public fact was filed or published */
  date: string
}

export interface ReasonsFile {
  built: string
  /** last problem, in plain words */
  note: string | null
  /** trade key → what was found. [] = looked up, nothing public. No entry = not looked up. */
  trades: Record<string, Reason[]>
}

/**
 * The same trade has one key wherever it is shown: a saved row already carries it; a live SEC line on a
 * stock page is matched by its report, side and day. null = never looked up (awards, tax, gifts...).
 */
export function reasonKey(r: Pick<Row, 'key' | 'url' | 'side' | 'date'>): string | null {
  if (!r.key.startsWith('live|')) return r.key
  const acc = accOf(r.url)
  return acc && r.side !== 'other' && r.date ? `${acc}|${r.side}|${r.date}` : null
}
